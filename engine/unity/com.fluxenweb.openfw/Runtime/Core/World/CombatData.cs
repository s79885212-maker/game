// Данные боя (data/combat.json) и их проверка; перенос CombatData, validateCombat и validateEnemySpells из src/world/combat.ts.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    public sealed class CombatData
    {
        public HeroParams Hero;
        /// <summary>Смысл состояний: метка → что делает.</summary>
        public Dictionary<string, StateDef> States = new Dictionary<string, StateDef>();
        public AiParams Ai;
        public List<EnemyKind> Enemies = new List<EnemyKind>();
        public List<CampDef> Camps = new List<CampDef>();

        public static CombatData FromJson(Json j)
        {
            var d = new CombatData { Hero = HeroParams.FromJson(j["hero"]), Ai = AiParams.FromJson(j["ai"]) };
            foreach (var kv in j["states"].Entries) d.States[kv.Key] = StateDef.FromJson(kv.Value);
            foreach (var e in j["enemies"].Items) d.Enemies.Add(EnemyKind.FromJson(e));
            foreach (var c in j["camps"].Items) d.Camps.Add(CampDef.FromJson(c));
            return d;
        }

        private static bool Pos(Json v) => v.IsNumber && v.AsNumber > 0;

        /// <summary>Проверка data/combat.json: ссылки на точки, виды, метки; числа в разумных пределах. Пусто — всё в порядке.</summary>
        public static List<string> Validate(Json data, Area area, ICollection<string> tags)
        {
            var c = new DataCheck();
            var hero = data["hero"];
            c.Need(Pos(hero["hp"]), "hero.hp должен быть > 0");
            foreach (var t in JsonGet.Strings(hero["tags"])) c.Need(tags.Contains(t), $"hero: неизвестная метка {t}");
            foreach (var k in JsonGet.Strings(hero["respawn"]["kinds"])) c.Need(area.Points.Exists(p => p.Kind == k), $"hero.respawn.kinds: нет точек вида {k}");
            foreach (var kv in data["states"].Entries)
            {
                c.Need(tags.Contains(kv.Key), $"states.{kv.Key}: метки нет в tags.json");
                c.Need(Pos(kv.Value["seconds"]), $"states.{kv.Key}: seconds должен быть > 0");
                if (!kv.Value["move"].IsUndefined) c.Need(DataCheck.Ge(kv.Value["move"], 0), $"states.{kv.Key}: move ≥ 0");
            }
            foreach (var f in new[] { "after", "every", "repath", "detour", "slack", "cells", "maxCells" }) c.Need(Pos(data["ai"]["path"][f]), $"ai.path.{f} должен быть > 0");
            var ids = new HashSet<string>();
            foreach (var k in data["enemies"].Items) CheckEnemy(c, k, ids, tags);
            foreach (var camp in data["camps"].Items)
            {
                string where = $"лагерь {Js.Str(camp["point"])}";
                var p = area.Points.Find(x => x.Id == camp["point"].AsString);
                if (p == null) c.Add($"{where}: нет такой точки в area.json");
                else c.Need(p.Kind == "enemy", $"{where}: точка не вида enemy");
                foreach (var u in camp["units"].Items) c.Need(ids.Contains(Js.Str(u["kind"])), $"{where}: нет вида врага {Js.Str(u["kind"])}");
                c.Need(Pos(camp["respawn"]), $"{where}: respawn должен быть > 0");
            }
            return c.Problems;
        }

        private static void CheckEnemy(DataCheck c, Json k, HashSet<string> ids, ICollection<string> tags)
        {
            string id = Js.Str(k["id"]), where = $"враг {id}";
            c.Need(ids.Add(id), $"{where}: id повторяется");
            foreach (var f in new[] { "hp", "speed", "sight", "leash" }) c.Need(Pos(k[f]), $"{where}: {f} должен быть > 0");
            foreach (var t in JsonGet.Strings(k["tags"]).Concat(JsonGet.Strings(k["habitat"]))) c.Need(tags.Contains(t), $"{where}: неизвестная метка {t}");
            bool attack = Js.Truthy(k["attack"]);
            c.Need(attack || k["spells"].Count > 0, $"{where}: нет ни attack, ни spells — ему нечем драться");
            if (attack) foreach (var f in new[] { "damage", "reach", "cooldown" }) c.Need(Pos(k["attack"][f]), $"{where}: attack.{f} должен быть > 0");
            c.Need(k["parts"].IsArray && k["parts"].Count > 0, $"{where}: нет фигур (parts)");
            var hunt = k["hunt"];
            if (!Js.Truthy(hunt)) return;
            foreach (var f in new[] { "range", "night", "retry", "bite", "sprint", "leash", "feed" }) c.Need(Pos(hunt[f]), $"{where}: hunt.{f} должен быть > 0");
            var every = hunt["every"];
            c.Need(Pos(every[0]) && every[1].IsNumber && every[1].AsNumber >= every[0].AsNumber, $"{where}: hunt.every — [от > 0, до ≥ от]");
            c.Need(hunt["prey"].Count > 0, $"{where}: hunt.prey — на кого охотится");
            c.Need(attack, $"{where}: охотнику нужен attack (замах и перерыв укуса)");
        }

        /// <summary>Заклинания врагов: каждое кастуется чисто. check(запись) — null, если всё хорошо, иначе — что не так.</summary>
        public List<string> ValidateSpells(Func<string, string> check)
        {
            var problems = new List<string>();
            foreach (var k in Enemies)
            {
                foreach (var s in k.Spells)
                {
                    string why = check(s.Chain);
                    if (why != null) problems.Add($"враг {k.Id}: {s.Chain} — {why}");
                }
            }
            return problems;
        }
    }
}
