// Предметы мага и руки (перенос src/spell/gear.ts, этап О3, vision §22).
//
// Есть свободная рука или в руке предмет мага (посох, жезл) — маг колдует свободно; обе руки заняты оружием —
// стабильность ниже. Предметы повышают стабильность и контроль, хранят ману, дают склонность к аспекту.
// Посох — оружие и предмет сразу (weapons.json → focus). Здесь только «что действует»; силу и стабильность
// считает Cast (CastOptions.Gear). Данные — data/magic/items.json.

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class ItemRules
    {
        public int MaxRings;
        public List<MageItem> Items = new List<MageItem>();
        /// <summary>Что надевают: без посохов-оружия (weapons.json → focus) — их берут в руки как оружие.</summary>
        public List<MageItem> Wearable = new List<MageItem>();

        private static readonly string[] Kinds = { "staff", "wand", "ring" };

        /// <summary>Проверить items.json: аспекты — из materials.json, посох оружия (focus) — из списка.</summary>
        public static ItemRules Create(Json raw, IEnumerable<string> aspects, IReadOnlyCollection<Weapon> weapons)
        {
            var known = new HashSet<string>(aspects);
            var c = new DataCheck();
            var items = raw["items"].Items;
            c.Need(raw["maxRings"].IsInteger && raw["maxRings"].AsNumber >= 0, "maxRings — целое ≥ 0");
            var ids = new HashSet<string>();
            foreach (var it in items)
            {
                var where = $"предмет {Js.Str(it["id"])}";
                bool ring = DataCheck.Is(it["kind"], "ring"), noHands = DataCheck.Is(it["hands"], 0);
                c.Need(ids.Add(Js.Str(it["id"])), $"{where}: повтор id");
                c.Need(Kinds.Contains(Js.Str(it["kind"])), $"{where}: kind — одно из {string.Join(", ", Kinds)}");
                c.Need(noHands || DataCheck.Is(it["hands"], 1) || DataCheck.Is(it["hands"], 2), $"{where}: hands — 0, 1 или 2");
                c.Need(!ring || noHands, $"{where}: кольцо не занимает рук (hands 0)");
                c.Need(ring || !noHands, $"{where}: посох и жезл держат в руке (hands 1 или 2)");
                c.Need(DataCheck.Ge(it["stability"], 0) && DataCheck.Le(it["stability"], 0.3), $"{where}: stability от 0 до 0,3");
                c.Need(DataCheck.Ge(it["control"], 0) && DataCheck.Le(it["control"], 0.3), $"{where}: control от 0 до 0,3");
                c.Need(DataCheck.Ge(it["mana"], 0), $"{where}: mana ≥ 0");
                bool noAspect = it["aspect"].Kind == JsonKind.Null;
                c.Need(noAspect || known.Contains(Js.Str(it["aspect"])), $"{where}: аспекта «{Js.Str(it["aspect"])}» нет в materials.json → aspects");
                c.Need(DataCheck.Ge(it["aspectPower"], 1), $"{where}: aspectPower ≥ 1 (склонность не ослабляет)");
                c.Need(!noAspect || DataCheck.Is(it["aspectPower"], 1), $"{where}: без аспекта aspectPower должен быть 1");
            }
            foreach (var w in weapons)
            {
                if (string.IsNullOrEmpty(w.Focus)) continue;
                var it = items.FirstOrDefault(x => DataCheck.Is(x["id"], w.Focus));
                if (it == null) c.Add($"оружие {w.Id}: focus «{w.Focus}» — нет такого предмета");
                else c.Need(!DataCheck.Is(it["kind"], "ring"), $"оружие {w.Id}: focus — посох или жезл, не кольцо");
            }
            c.ThrowIfAny("data/magic/items.json");
            var rules = new ItemRules
            {
                MaxRings = (int)raw["maxRings"].AsNumber,
                Items = items.Select(it => new MageItem
                {
                    Id = it["id"].AsString,
                    Name = it["name"].AsString,
                    Kind = it["kind"].AsString,
                    Hands = it["hands"].AsNumber,
                    Stability = it["stability"].AsNumber,
                    Control = it["control"].AsNumber,
                    Mana = it["mana"].AsNumber,
                    Aspect = it["aspect"].AsString,
                    AspectPower = it["aspectPower"].AsNumber,
                    Text = it["text"].AsString,
                }).ToList(),
            };
            rules.Wearable = rules.Items.FindAll(it => weapons.All(w => w.Focus != it.Id));
            return rules;
        }
    }

    /// <summary>Предмет надет, но не действует, и почему.</summary>
    public sealed class IdleItem
    {
        public MageItem Item;
        public string Why;
    }

    /// <summary>Что маг держит и что из этого действует — для каста (CastOptions.Gear) и запаса маны.</summary>
    public sealed class Gear : CastGear
    {
        public List<IdleItem> Off = new List<IdleItem>();
        /// <summary>Сколько маны хранят действующие предметы.</summary>
        public double Mana => Items.Sum(it => it.Mana);

        /// <summary>
        /// Что действует при оружии weapon вида kind (null — руки пусты) и надетых предметах (id). Предмет, который
        /// не влез в руки рядом с оружием, и кольца сверх MaxRings — в Off с объяснением.
        /// </summary>
        public static Gear For(ItemRules rules, Weapon weapon, WeaponKind kind, IEnumerable<string> items)
        {
            if (kind == null) weapon = null;
            var gear = new Gear();
            double free = 2 - (weapon != null ? kind.Hands : 0);
            var focus = string.IsNullOrEmpty(weapon?.Focus) ? null : rules.Items.Find(x => x.Id == weapon.Focus);
            bool focusInHand = focus != null;
            if (focus != null) gear.Items.Add(focus);
            int rings = 0;
            foreach (var id in items.Distinct())
            {
                var it = rules.Items.Find(x => x.Id == id);
                if (it == null || it == focus) continue;
                if (it.Kind == "ring")
                {
                    if (rings >= rules.MaxRings)
                    {
                        gear.Off.Add(new IdleItem { Item = it, Why = $"больше {rules.MaxRings} колец не надеть" });
                        continue;
                    }
                    rings++;
                    gear.Items.Add(it);
                }
                else if (it.Hands <= free)
                {
                    free -= it.Hands;
                    focusInHand = true;
                    gear.Items.Add(it);
                }
                else
                {
                    gear.Off.Add(new IdleItem { Item = it, Why = $"нужно рук: {N(it.Hands)}, " + (weapon != null ? $"а {weapon.Name} занимает {kind.Hands}" : $"свободно {N(free)}") });
                }
            }
            gear.BusyHands = free <= 0 && !focusInHand && weapon != null ? weapon.Name : null;
            return gear;
        }

        /// <summary>Короткое описание предмета для подсказки; aspectName — имя аспекта по id.</summary>
        public static string Describe(MageItem it, System.Func<string, string> aspectName)
        {
            var parts = new List<string>();
            if (it.Stability != 0) parts.Add($"стабильность +{N(Js.Round(it.Stability * 100))}%");
            if (it.Control != 0) parts.Add($"контроль +{N(Js.Round(it.Control * 100))}%");
            if (it.Mana != 0) parts.Add($"мана +{N(it.Mana)}");
            if (!string.IsNullOrEmpty(it.Aspect) && it.AspectPower != 1) parts.Add($"{aspectName(it.Aspect)} ×{Comma(it.AspectPower)}");
            if (it.Hands != 0) parts.Add(it.Hands == 2 ? "в обе руки" : "в одну руку");
            return string.Join(" · ", parts);
        }
    }
}
