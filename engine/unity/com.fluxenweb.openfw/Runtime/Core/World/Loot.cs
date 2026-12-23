// Добыча — перенос src/world/loot.ts бит в бит: павший роняет предметы по таблице data/loot.json,
// они лежат на земле, герой подбирает их, проходя рядом, — в сумку. Бросок — по seed, имени павшего и номеру
// его смерти, поэтому одинаков в песочнице и в Unity. Сверка — build/golden/life.json (npm run golden:life).

using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using OpenFW.Core;

namespace OpenFW.World
{
    public sealed class LootItem
    {
        public string Name, Kind, Color;
    }

    public sealed class LootEntry
    {
        public string Item;
        /// <summary>Вероятность 0…1 (нет — 1).</summary>
        public double? Chance;
        /// <summary>Сколько [от, до] (нет — 1).</summary>
        public int[] Count;
    }

    public sealed class LootData
    {
        public int Seed;
        public double Pickup, Lasts, Stack, Scatter;
        public Dictionary<string, LootItem> Items = new Dictionary<string, LootItem>();
        public Dictionary<string, List<LootEntry>> Tables = new Dictionary<string, List<LootEntry>>();

        public static LootData FromJson(Json j)
        {
            var d = new LootData
            {
                Seed = (int)j["seed"].AsNumber,
                Pickup = JsonGet.Num(j["pickup"]),
                Lasts = JsonGet.Num(j["lasts"]),
                Stack = JsonGet.Num(j["stack"]),
                Scatter = JsonGet.Num(j["scatter"]),
            };
            foreach (var kv in j["items"].Entries)
            {
                if (kv.Key.StartsWith("_")) continue;
                d.Items[kv.Key] = new LootItem { Name = kv.Value["name"].AsString, Kind = kv.Value["kind"].AsString, Color = kv.Value["color"].AsString };
            }
            foreach (var kv in j["tables"].Entries)
            {
                if (kv.Key.StartsWith("_")) continue;
                var rows = new List<LootEntry>();
                foreach (var r in kv.Value.Items)
                {
                    var c = r["count"];
                    rows.Add(new LootEntry
                    {
                        Item = r["item"].AsString,
                        Chance = JsonGet.OptNum(r["chance"]),
                        Count = c.IsArray ? new[] { (int)c[0].AsNumber, (int)c[1].AsNumber } : null,
                    });
                }
                d.Tables[kv.Key] = rows;
            }
            return d;
        }
    }

    /// <summary>Предмет на земле.</summary>
    public sealed class Drop
    {
        public int Id;
        public string Item;
        public int Count;
        public double X, Z;
        /// <summary>Когда исчезнет, если не подобрать.</summary>
        public double Until;
    }

    public sealed class LootEvent
    {
        /// <summary>drop, pickup, full, expire.</summary>
        public string Type;
        public Drop Drop;
        public int Taken;
    }

    public sealed class LootRoll
    {
        public string Item;
        public int Count;
    }

    public sealed class Loot
    {
        public readonly LootData Data;
        public readonly List<Drop> Drops = new List<Drop>();
        /// <summary>Сумка: предмет → сколько.</summary>
        public readonly Dictionary<string, int> Bag = new Dictionary<string, int>();
        private int _nextId = 1;

        public Loot(LootData d)
        {
            Data = d;
        }

        /// <summary>Число из строки (FNV-1a по кодам UTF-16): одинаково в TS и C#.</summary>
        public static int KeyHash(string s)
        {
            unchecked
            {
                int h = (int)0x811c9dc5;
                foreach (char ch in s)
                {
                    h ^= ch;
                    h *= 0x01000193;
                }
                return h;
            }
        }

        /// <summary>Бросок по таблице: что выпало. key — имя павшего, n — номер его смерти. Нет таблицы — ничего.</summary>
        public static List<LootRoll> Roll(LootData d, string table, string key, int n)
        {
            var out_ = new List<LootRoll>();
            if (!d.Tables.TryGetValue(table, out var rows)) return out_;
            int k = KeyHash(key);
            for (int i = 0; i < rows.Count; i++)
            {
                var row = rows[i];
                double R(int j) => Noise.Hash(k, unchecked(n * 64 + i * 4 + j), d.Seed);
                if (R(0) >= (row.Chance ?? 1)) continue;
                int a = row.Count?[0] ?? 1, b = row.Count?[1] ?? 1;
                out_.Add(new LootRoll { Item = row.Item, Count = a + Math.Min(b - a, (int)Math.Floor(R(1) * (b - a + 1))) });
            }
            return out_;
        }

        /// <summary>Павший уронил добычу: таблица, где (x, z), имя key и номер смерти n. Предметы раскатываются на scatter м.</summary>
        public List<LootEvent> DropFrom(string table, string key, int n, double x, double z, double now)
        {
            var events = new List<LootEvent>();
            int k = KeyHash(key);
            var rolled = Roll(Data, table, key, n);
            for (int i = 0; i < rolled.Count; i++)
            {
                double a = Noise.Hash(k, unchecked(n * 64 + 40 + i), Data.Seed + 1) * Math.PI * 2;
                double rr = Data.Scatter * (0.4 + 0.6 * Noise.Hash(k, unchecked(n * 64 + 50 + i), Data.Seed + 1));
                var drop = new Drop { Id = _nextId++, Item = rolled[i].Item, Count = rolled[i].Count, X = x + Math.Cos(a) * rr, Z = z + Math.Sin(a) * rr, Until = now + Data.Lasts };
                Drops.Add(drop);
                events.Add(new LootEvent { Type = "drop", Drop = drop });
            }
            return events;
        }

        /// <summary>Шаг: герой (живой) подбирает то, что ближе pickup; залежавшееся исчезает.</summary>
        public List<LootEvent> Update(double now, double hx, double hz, bool alive)
        {
            var events = new List<LootEvent>();
            for (int i = Drops.Count - 1; i >= 0; i--)
            {
                var dr = Drops[i];
                if (now >= dr.Until)
                {
                    Drops.RemoveAt(i);
                    events.Add(new LootEvent { Type = "expire", Drop = dr });
                    continue;
                }
                if (!alive || Geo.Hypot(dr.X - hx, dr.Z - hz) > Data.Pickup) continue;
                int have = Bag.TryGetValue(dr.Item, out var h) ? h : 0;
                int taken = (int)Math.Min(dr.Count, Data.Stack - have);
                if (taken <= 0)
                {
                    events.Add(new LootEvent { Type = "full", Drop = dr });
                    continue;
                }
                Bag[dr.Item] = have + taken;
                dr.Count -= taken;
                events.Add(new LootEvent { Type = "pickup", Drop = dr, Taken = taken });
                if (dr.Count <= 0) Drops.RemoveAt(i);
            }
            return events;
        }

        /// <summary>Название предмета (для журнала).</summary>
        public string NameOf(string item) => Data.Items.TryGetValue(item, out var it) ? it.Name : item;

        public void Reset()
        {
            Drops.Clear();
            Bag.Clear();
        }

        private static readonly Regex Hex = new Regex("^#[0-9a-f]{6}$");

        /// <summary>Проверка data/loot.json (как validateLoot): те же сообщения.</summary>
        public static List<string> Validate(LootData d, IEnumerable<string> owners)
        {
            var problems = new List<string>();
            if (!(d.Pickup > 0)) problems.Add("loot.json: pickup должен быть > 0");
            if (!(d.Lasts > 0)) problems.Add("loot.json: lasts должен быть > 0");
            if (!(d.Stack > 0)) problems.Add("loot.json: stack должен быть > 0");
            foreach (var kv in d.Items)
            {
                if (string.IsNullOrEmpty(kv.Value.Name)) problems.Add($"loot.json: у предмета {kv.Key} нет name");
                if (!Hex.IsMatch(kv.Value.Color ?? "")) problems.Add($"loot.json: у предмета {kv.Key} цвет не #rrggbb");
            }
            foreach (var kv in d.Tables)
            {
                foreach (var r in kv.Value)
                {
                    if (!d.Items.ContainsKey(r.Item)) problems.Add($"loot.json: таблица {kv.Key} — нет предмета {r.Item}");
                    if (r.Chance.HasValue && !(r.Chance > 0 && r.Chance <= 1)) problems.Add($"loot.json: таблица {kv.Key}, {r.Item} — chance 0…1");
                    if (r.Count != null && !(r.Count[0] >= 1 && r.Count[1] >= r.Count[0])) problems.Add($"loot.json: таблица {kv.Key}, {r.Item} — count [от ≥ 1, до ≥ от]");
                }
            }
            foreach (var o in owners) if (!d.Tables.ContainsKey(o)) problems.Add($"loot.json: нет таблицы для {o}");
            return problems;
        }
    }
}
