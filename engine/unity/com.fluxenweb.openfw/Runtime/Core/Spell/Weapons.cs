// Реакции по меткам и удар оружием (перенос src/spell/weapon.ts): проверка данных, реакции, удар, приёмы.
// Две метки встретились (жар + горючее) — реакция с прибавкой к урону и состояниями на цели.
// Зачарование клинка — Enchanting.cs, мана воина — Inner.cs, мастерство вида — ArmsMastery.cs.

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public static class Weapons
    {
        private static readonly string[] Groups = { "one_handed", "two_handed", "ranged", "unarmed" };
        private static readonly ArmsBonus NoBonus = new ArmsBonus();

        // --- Данные ---

        /// <summary>Проверить reactions.json: метки должны быть в tags.json.</summary>
        public static List<TagReaction> CreateReactions(Json raw, IEnumerable<string> knownTags)
        {
            var list = raw["reactions"].IsNullish ? raw : raw["reactions"];
            var tags = new HashSet<string>(knownTags);
            var c = new DataCheck();
            var ids = new HashSet<string>();
            foreach (var r in list.Items)
            {
                var id = Js.Str(r["id"]);
                c.Need(ids.Add(id), $"реакция {id}: повтор id");
                foreach (var t in new[] { r["a"], r["b"] }.Concat(r["adds"].Items)) c.Need(tags.Contains(Js.Str(t)), $"реакция {id}: метки «{Js.Str(t)}» нет в tags.json");
                c.Need(DataCheck.Ge(r["powerBonus"], 0), $"реакция {id}: powerBonus ≥ 0");
            }
            c.ThrowIfAny("data/reactions.json");
            return list.Items.Select(r => new TagReaction
            {
                Id = r["id"].AsString,
                Name = r["name"].AsString,
                A = r["a"].AsString,
                B = r["b"].AsString,
                PowerBonus = r["powerBonus"].AsNumber,
                Fx = r["fx"].AsString,
                Adds = DataCheck.Strings(r["adds"]),
            }).ToList();
        }

        /// <summary>Проверить weapons.json → weapons.</summary>
        public static List<Weapon> Create(Json raw, IEnumerable<string> knownTags)
        {
            var list = raw["weapons"].Items;
            var tags = new HashSet<string>(knownTags);
            var c = new DataCheck();
            foreach (var w in list)
            {
                var id = Js.Str(w["id"]);
                c.Need(DataCheck.Ge(w["damage"], 0) && DataCheck.Gt(w["swingTime"], 0) && DataCheck.Gt(w["reach"], 0) && DataCheck.Gt(w["arc"], 0),
                    $"оружие {id}: нужны damage ≥ 0, swingTime, reach, arc > 0");
                foreach (var t in w["tags"].Items) c.Need(tags.Contains(Js.Str(t)), $"оружие {id}: метки «{Js.Str(t)}» нет в tags.json");
                c.Need(DataCheck.Ge(w["stamina"], 0), $"оружие {id}: stamina ≥ 0");
                c.Need(DataCheck.Ge(w["guard"], 0) && DataCheck.Le(w["guard"], 1), $"оружие {id}: guard от 0 до 1");
                c.Need(w["kind"].IsString && raw["kinds"].Items.Any(k => DataCheck.Is(k["id"], w["kind"].AsString)), $"оружие {id}: нет вида «{Js.Str(w["kind"])}» в kinds");
            }
            c.Need(list.Count > 0, "нет ни одного оружия");
            c.ThrowIfAny("data/weapons.json");
            return list.Select(w => new Weapon
            {
                Id = w["id"].AsString,
                Name = w["name"].AsString,
                Damage = w["damage"].AsNumber,
                SwingTime = w["swingTime"].AsNumber,
                Reach = w["reach"].AsNumber,
                Arc = w["arc"].AsNumber,
                Tags = DataCheck.Strings(w["tags"]),
                Color = w["color"].AsString,
                Glow = w["glow"].AsString,
                Length = w["length"].AsNumber,
                Stamina = w["stamina"].AsNumber,
                Guard = w["guard"].AsNumber,
                Kind = w["kind"].AsString,
                Focus = w["focus"].AsString,
            }).ToList();
        }

        /// <summary>Проверить виды оружия и приёмы (weapons.json → kinds). states — id состояний боя; null — не проверять.</summary>
        public static List<WeaponKind> CreateKinds(Json raw, IEnumerable<string> states = null)
        {
            var known = states == null ? null : new HashSet<string>(states);
            var c = new DataCheck();
            foreach (var k in raw["kinds"].Items)
            {
                var id = Js.Str(k["id"]);
                c.Need(Groups.Contains(Js.Str(k["group"])), $"вид {id}: group — одно из {string.Join(", ", Groups)}");
                c.Need(DataCheck.Is(k["hands"], 1) || DataCheck.Is(k["hands"], 2), $"вид {id}: hands — 1 или 2 (сколько рук занимает)");
                c.Need(k["moves"].Count > 0, $"вид {id}: нет приёмов");
                var ids = new HashSet<string>();
                foreach (var m in k["moves"].Items)
                {
                    var mid = Js.Str(m["id"]);
                    c.Need(ids.Add(mid), $"вид {id}: повтор приёма {mid}");
                    foreach (var f in new[] { "damageMul", "staminaMul", "timeMul" }) c.Need(DataCheck.Gt(m[f], 0), $"приём {id}.{mid}: {f} > 0");
                    c.Need(m["reachMul"].IsUndefined || DataCheck.Gt(m["reachMul"], 0), $"приём {id}.{mid}: reachMul > 0");
                    c.Need(m["arc"].IsUndefined || (DataCheck.Gt(m["arc"], 0) && DataCheck.Le(m["arc"], 360)), $"приём {id}.{mid}: arc от 0 до 360");
                    c.Need(m["push"].IsUndefined || DataCheck.Gt(m["push"], 0), $"приём {id}.{mid}: push > 0");
                    c.Need(!Js.Truthy(m["state"]) || known == null || known.Contains(Js.Str(m["state"])), $"приём {id}.{mid}: нет состояния «{Js.Str(m["state"])}» в combat.json");
                }
            }
            c.ThrowIfAny("data/weapons.json → kinds");
            return raw["kinds"].Items.Select(k => new WeaponKind
            {
                Id = k["id"].AsString,
                Name = k["name"].AsString,
                Group = k["group"].AsString,
                Hands = (int)k["hands"].AsNumber,
                Model = k["model"].AsString,
                Moves = k["moves"].Items.Select(m => new Move
                {
                    Id = m["id"].AsString,
                    Name = m["name"].AsString,
                    DamageMul = m["damageMul"].AsNumber,
                    StaminaMul = m["staminaMul"].AsNumber,
                    TimeMul = m["timeMul"].AsNumber,
                    ReachMul = DataCheck.OptNum(m["reachMul"]),
                    Arc = DataCheck.OptNum(m["arc"]),
                    Ranged = Js.Truthy(m["ranged"]),
                    Push = DataCheck.OptNum(m["push"]),
                    State = m["state"].AsString,
                    Text = m["text"].AsString,
                }).ToList(),
            }).ToList();
        }

        // --- Удар ---

        /// <summary>Реакции между двумя наборами меток (в любую сторону).</summary>
        public static List<TagReaction> FindReactions(IEnumerable<string> tagsA, IEnumerable<string> tagsB, List<TagReaction> reactions)
        {
            var a = new HashSet<string>(tagsA);
            var b = new HashSet<string>(tagsB);
            return reactions.Where(r => (a.Contains(r.A) && b.Contains(r.B)) || (a.Contains(r.B) && b.Contains(r.A))).ToList();
        }

        /// <summary>Один удар по цели с метками targetTags: урон оружия + прибавки реакций.</summary>
        public static StrikeResult Strike(Weapon weapon, IEnumerable<string> targetTags, List<TagReaction> reactions) =>
            Strike(weapon, weapon.Damage, weapon.Name, targetTags, reactions);

        private static StrikeResult Strike(Weapon weapon, double damage, string name, IEnumerable<string> targetTags, List<TagReaction> reactions)
        {
            var found = FindReactions(weapon.Tags, targetTags, reactions);
            var parts = new List<string> { $"{name} {N(damage)}" };
            parts.AddRange(found.Select(Describe));
            return new StrikeResult
            {
                Damage = R1(damage + found.Sum(r => r.PowerBonus)),
                Tags = weapon.Tags.ToList(),
                Reactions = found,
                Adds = Union(found.SelectMany(r => r.Adds)),
                Parts = parts,
            };
        }

        /// <summary>«Возгорание +4».</summary>
        internal static string Describe(TagReaction r) => $"{r.Name} +{N(r.PowerBonus)}";

        /// <summary>Приём move оружия с бонусом мастерства. Реакции меток клинка с целью — как у обычного удара.</summary>
        public static MoveUse Use(Weapon weapon, Move move, List<TagReaction> reactions, ArmsBonus bonus = null)
        {
            bonus ??= NoBonus;
            double damage = R1(weapon.Damage * move.DamageMul * bonus.Damage);
            return new MoveUse
            {
                Move = move,
                Name = move.Name,
                Damage = damage,
                Stamina = R1(weapon.Stamina * move.StaminaMul * bonus.Stamina),
                Time = R2(weapon.SwingTime * move.TimeMul * bonus.Time),
                Reach = R1(weapon.Reach * (move.ReachMul ?? 1)),
                Arc = move.Arc ?? weapon.Arc,
                Ranged = move.Ranged,
                Push = move.Push ?? 0,
                State = move.State,
                Hit = tags =>
                {
                    var r = Strike(weapon, damage, $"{weapon.Name}: {move.Name}", tags, reactions);
                    if (!string.IsNullOrEmpty(move.State)) r.Adds = Union(r.Adds, new[] { move.State });
                    return r;
                },
            };
        }

        /// <summary>Описание клинка для интерфейса; tagName — название метки (tags.json → names).</summary>
        public static string Describe(Weapon w, System.Func<string, string> tagName)
        {
            var own = string.Join(", ", w.Tags.Select(tagName));
            return $"урон {N(w.Damage)} · удар {N(w.SwingTime)} с · {N(w.Reach)} м · сил {N(w.Stamina)} · блок {N(Js.Round(w.Guard * 100))}%{(own != "" ? $" · эффект: {own}" : "")}";
        }
    }
}
