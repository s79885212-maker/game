// Проигрыватель боя из golden: те же входы шага (действие героя, где он стоит) → события и снимок мира.
// Порядок в шаге — как act и playStep в tools/golden/fight-world.ts; так же его будет вызывать игра в Unity.

using System;
using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Tests
{
    internal sealed class FightPlayer
    {
        private readonly MagicKit _kit;
        private readonly WarriorParams _warrior;
        private readonly GroundMagic _ground;
        private readonly Defense _defense;
        private readonly Combat _combat;
        private readonly Allies _allies;

        public FightPlayer(Area area, Terrain t, TerrainParams p, List<Prop> props, PropsParams pp, EffectsParams ep, CombatData data, WarriorParams warrior, MagicKit kit)
        {
            _kit = kit;
            _warrior = warrior;
            _ground = new GroundMagic(area, t, props, pp, ep, kit.React);
            var walker = new Walker(area, t, p, props, pp, _ground);
            _defense = new Defense(warrior, kit.PropTags);
            var sword = kit.Arm("SWORD").Weapon;
            _combat = new Combat(area, data, walker, CombatTools.From(kit, _ground, _defense, () => sword));
            _allies = new Allies(kit.WorldRules.Summon.Limit, (ax, az, bx, bz) => walker.CanStep(ax, az, bx, bz));
        }

        public static RaiseEffect Raise(Json j) => new RaiseEffect { Seconds = j["seconds"].AsNumber, HpShare = j["hpShare"].AsNumber, TouchDamage = j["touchDamage"].AsNumber };

        /// <summary>Шаг e эталона: возвращает то же самое, посчитанное ядром C#.</summary>
        public Json Step(Json e, double now, double dt)
        {
            var got = Json.NewObject();
            if (e["op"].IsObject) got.Set("op", e["op"]).Set("out", Act(e["op"], now));
            double x = e["hero"][0].AsNumber, z = e["hero"][1].AsNumber;
            got.Set("hero", e["hero"]);
            Advance(now, dt, x, z, e["hero"][2].AsNumber, e["hero"][3].AsNumber, got);
            if (e["world"].IsObject) got.Set("world", Snapshot(now, x, z));
            return got;
        }

        private static Json View(List<AllyEvent> events) => Json.Array(events.Select(CombatView.Event));

        private Json Call(Summon spec, Json op, double now)
        {
            var events = new List<AllyEvent>();
            _allies.Call(spec, op["x"].AsNumber, op["z"].AsNumber, now, events);
            return View(events);
        }

        private Json Act(Json op, double now)
        {
            var enemies = _combat.Enemies;
            var e = op["enemy"].IsString ? enemies.List.Find(q => q.Id == op["enemy"].AsString) : null;
            double x = op["x"].AsNumber, z = op["z"].AsNumber;
            switch (op["do"].AsString)
            {
                case "state": enemies.AddState(e, op["tag"].AsString, now, op["seconds"].IsNumber ? op["seconds"].AsNumber : (double?)null); break;
                case "push": enemies.Push(e, x, z, op["meters"].AsNumber); break;
                case "place": enemies.Place(e, x, z); break;
                case "dispel":
                    var removed = enemies.Dispel(e, _kit.WorldRules.DispelStates, now, out bool interrupted);
                    return Json.NewObject().Set("removed", CombatView.Strings(removed)).Set("interrupted", interrupted);
                case "hurt":
                    e.Hp -= op["amount"].AsNumber;
                    var woke = new List<CombatEvent>();
                    enemies.Provoke(e, woke);
                    return Json.Array(woke.Select(CombatView.Event));
                case "cast":
                    return CombatView.Report(_ground.Cast(_kit.Impact(op["chain"].AsString).Impact, new Vec2(x, z), new Vec2(op["dx"].AsNumber, op["dz"].AsNumber), now));
                case "summon": return Call(_kit.Cast(op["chain"].AsString).Summon, op, now);
                case "raise": return Call(Allies.Spirit(_combat.Data.Enemies.Find(k => k.Id == op["kind"].AsString), Raise(op["raise"]), _kit.WorldRules.Summon), op, now);
                case "clear":
                    var gone = new List<AllyEvent>();
                    _allies.Clear(gone);
                    return View(gone);
                case "dodge": return CombatView.Attempt(_defense.Dodge(now));
                case "blockUp": _defense.BlockUp(now); break;
                case "blockDown": _defense.BlockDown(now); break;
                case "armor": return _defense.SetArmor(op["id"].AsString, now).Id;
                case "boost": _defense.SetBoost(op["power"].IsNumber ? _warrior.Inner.Body(op["power"].AsNumber) : null, now); break;
                case "heroState": _combat.Hero.AddState(op["tag"].AsString, now); break;
                case "respawn": return _combat.Respawn().Id;
                case "reset": _combat.Reset(); break;
                default: throw new InvalidOperationException($"неизвестное действие {op}");
            }
            return Json.Undefined;
        }

        /// <summary>Земля → враги и герой → существа; удары существ и по существам считаются тут же.</summary>
        private void Advance(double now, double dt, double x, double z, double faceX, double faceZ, Json got)
        {
            _ground.Tick(now);
            var events = new List<CombatEvent>();
            _combat.Update(now, dt, x, z, faceX, faceZ, _allies.List, events);
            got.Set("events", Json.Array(events.Select(CombatView.Event)));
            foreach (var e in events) if (e.Hit && e.Decoy != null) _allies.Hurt(e.Decoy, e.Type == CombatEventType.Attack ? e.Amount : e.Spell.Power);

            var foes = _combat.Enemies.List;
            var targets = foes.FindAll(e => e.Surfaced && !e.Status.Turned).ConvertAll(e => new AllyTarget { Id = e.Id, X = e.X, Z = e.Z, Alive = e.Mode != EnemyMode.Dead });
            var ally = new List<AllyEvent>();
            _allies.Update(now, dt, x, z, targets, ally);
            foreach (var e in ally)
            {
                if (e.Type != AllyEventType.Strike || !e.Hit) continue;
                var foe = foes.Find(q => q.Id == e.Target.Id);
                foe.Hp -= e.Damage;
                _combat.Enemies.Provoke(foe);
            }
            got.Set("ally", View(ally));
        }

        private Json Snapshot(double now, double x, double z)
        {
            var h = _combat.Hero;
            var near = _combat.Enemies.List.Where(e => e.Mode != EnemyMode.Idle || e.States.Count > 0 || Geo.Hypot(e.X - x, e.Z - z) < 90);
            return Json.NewObject()
                .Set("hero", CombatView.Row(h.Hp, h.Alive, h.Safe.Id, CombatView.States(h.States), _defense.Stamina(now)))
                .Set("enemies", Json.Array(near.Select(e => CombatView.Row(e.Id, e.X, e.Z, e.Yaw, e.Hp, CombatView.Low(e.Mode), e.Surfaced, e.ReadyAt, e.StuckFor, CombatView.States(e.States)))))
                .Set("camps", Json.Array(_combat.Enemies.Camps.Select(c => double.IsPositiveInfinity(c.RespawnAt) ? Json.Null : Json.Num(c.RespawnAt))))
                .Set("allies", Json.Array(_allies.List.Select(a => CombatView.Row(a.Id, a.Spec.Name, a.X, a.Z, a.Yaw, a.Hp, CombatView.Low(a.Mode), a.Until, a.Target?.Id))))
                .Set("ground", CombatView.Ground(_ground));
        }
    }
}
