// Что делает заклинание, когда долетело: земля и объекты, враг, сам маг; высшие действия (призвать, воскресить, переместить,
// развеять, остановить время); удар мечом. Вторая часть HeroMagic; порядок — как web/scene.js → playCast.
// Сами числа и правила — в ядре, здесь только вызовы и строки журнала.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        /// <summary>Своё существо, павшее в бою: его можно поднять «Воскресить».</summary>
        sealed class FallenAlly
        {
            public Summon Spec;
            public double X, Z, At;
        }

        // Сколько своих павших помним.
        const int KeepFallen = 8;
        readonly List<FallenAlly> fallen = new List<FallenAlly>();
        /// <summary>Уже поднятые духи: второй раз не встают.</summary>
        readonly HashSet<Ally> raised = new HashSet<Ally>();

        // ---------- куда попало ----------

        /// <summary>Упало на землю, воду или объект: след в мире, призыв, перенос — здесь.</summary>
        void Land(Flight f, double now)
        {
            SceneCast sc = f.Cast;
            Vector2 a = ToArea(f.Pos);
            string place = Place(f.Pos);
            if (look != null) look.Burst(sc.Visual, f.Pos);
            if (!Special(sc, a, null, now))
            {
                if (sc.Teleport) MoveHero(a);
                if (sc.Impact != null) Report(Name(sc), core.Ground.Cast(sc.Impact, new Vec2(a.x, a.y), GameWorld.AreaDir(f.Dir), now));
            }
            Practice(f.Chain, place, null);
        }

        void HitEnemy(Flight f, Enemy e, double now)
        {
            SceneCast sc = f.Cast;
            var at = new Vector2((float)e.X, (float)e.Z);
            Vector3 scene = game.OnGround(e.X, e.Z);
            string place = Place(scene);
            if (look != null) look.Burst(sc.Visual, scene + Vector3.up);
            if (!Special(sc, at, e, now))
            {
                if (sc.Teleport) MoveHero(Beside(at, 1.5f));
                Wound(sc, e, now);
                if (sc.Impact != null) core.Ground.Cast(sc.Impact, new Vec2(e.X, e.Z), GameWorld.AreaDir(f.Dir), now);
            }
            Practice(f.Chain, place, e.Kind.Id);
        }

        /// <summary>Урон (или лечение), реакции меток и состояния врага.</summary>
        void Wound(SceneCast sc, Enemy e, double now)
        {
            MagicKit kit = core.Kit;
            Enemies enemies = core.Combat.Enemies;
            var tags = new List<string>(e.Tags);
            tags.AddRange(e.States.Tags);
            SceneBet bet = Scene.Bet(sc, kit.WorldRules, tags);
            double bonus = 0;
            var reacted = new List<string>();
            foreach (TagReaction r in kit.React(sc.Impact != null ? sc.Impact.Tags : new List<string>(), tags))
            {
                bonus += r.PowerBonus;
                reacted.Add(r.Name);
                foreach (string add in r.Adds) enemies.AddState(e, add, now);
            }
            double amount = System.Math.Round((sc.PowerPerTarget + bonus) * bet.Mul * 10) / 10;
            string what = Name(sc) + " → " + e.Kind.Name;
            if (Scene.Kinds(sc).Contains("support"))
            {
                e.Hp = System.Math.Min(e.MaxHp, e.Hp + amount);
                what += ": +" + amount + " (лечит врага)";
            }
            else if (amount > 0)
            {
                e.Hp -= amount;
                what += ": −" + amount;
            }
            foreach (string state in sc.Applies)
            {
                if (sc.Charm != null && state == sc.Charm.State && e.Hp > sc.Charm.MaxHp)
                {
                    what += " · сопротивляется подчинению";
                    continue;
                }
                double? seconds = sc.TimeStop != null && state == sc.TimeStop.State ? sc.TimeStop.Seconds : (double?)null;
                enemies.AddState(e, state, now, seconds);
            }
            if (reacted.Count > 0) what += " · " + string.Join(", ", reacted);
            if (!bet.Met && sc.Condition != null) what += " · ✗ " + sc.Condition.Name;
            enemies.Provoke(e, game.Events);
            Log.Add(what, Palette.Hit);
        }

        /// <summary>Заклинание без направления — на себя: лечит, ставит свои состояния, зовёт существо.</summary>
        void OnSelf(SceneCast sc, double now)
        {
            if (look != null) look.Burst(sc.Visual, transform.position + Vector3.up);
            Vector2 a = ToArea(transform.position);
            if (Special(sc, a, null, now, true)) return;
            OpenFW.World.Hero h = core.Combat.Hero;
            string what = Name(sc);
            if (Scene.Kinds(sc).Contains("support") && sc.PowerPerTarget > 0)
            {
                h.Heal(sc.PowerPerTarget);
                what += ": +" + System.Math.Round(sc.PowerPerTarget * 10) / 10 + " здоровья";
            }
            foreach (string state in sc.Applies) h.AddState(state, now);
            Log.Add(what, Palette.Good);
        }

        /// <summary>
        /// Действия, после которых заклинание больше ничего не делает ни с целью, ни с местом: развеять, воскресить,
        /// остановить время вокруг себя, призвать. at — точка попадания (схема области), e — в кого попало или null.
        /// </summary>
        bool Special(SceneCast sc, Vector2 at, Enemy e, double now, bool self = false)
        {
            if (sc.Dispel != null)
            {
                if (self) DispelSelf(sc, now);
                else if (e != null) DispelEnemy(sc, e, now);
                else Log.Add(Name(sc) + ": развеивать нечего", Palette.Info);
                return true;
            }
            if (sc.Raise != null)
            {
                Raise(sc, at, now);
                return true;
            }
            if (self && sc.TimeStop != null)
            {
                StopAround(sc, at, now);
                return true;
            }
            if (sc.Summon == null) return false;
            // Рядом с магом — чуть впереди; у врага — между ним и магом; всегда там, где можно стоять.
            Vector3 f = Flat(transform.forward);
            if (self) at += new Vector2(f.x, -f.z) * 1.8f;
            else if (e != null) at = Beside(at, 1.8f);
            Vec2 p = core.Walker.StandNear(at.x, at.y);
            core.Allies.Call(sc.Summon, p.X, p.Z, now, game.AllyEvents);
            Log.Add("Призван: " + sc.Summon.Name, Palette.Good);
            return true;
        }

        /// <summary>Журнал: что заклинание или удар сделали с местом. Ничего — молчим.</summary>
        void Report(string who, ImpactReport r)
        {
            if (r.Reactions.Count == 0 && r.Changes.Count == 0) return;
            var parts = new List<string>();
            foreach (TagReaction x in r.Reactions) parts.Add(x.Name);
            foreach (GroundChange c in r.Changes) parts.Add(c.What + " — " + c.State);
            Log.Add(who + " → " + r.Surface + ": " + string.Join(", ", parts), Palette.Info);
        }

        // ---------- высшие действия ----------

        /// <summary>Антимагия на себя: снять чужую магию; пока держится — ни по магу, ни сам он не колдует.</summary>
        void DispelSelf(SceneCast sc, double now)
        {
            OpenFW.World.Hero h = core.Combat.Hero;
            foreach (string s in sc.Dispel.States) h.States.Remove(s);
            h.AddState(sc.Dispel.Ward, now, sc.Dispel.WardSeconds);
            Log.Add("Антимагия на " + sc.Dispel.WardSeconds + " с", Palette.Good);
        }

        void DispelEnemy(SceneCast sc, Enemy e, double now)
        {
            bool interrupted;
            List<string> removed = core.Combat.Enemies.Dispel(e, sc.Dispel.States, now, out interrupted);
            string what = interrupted ? "заклинание сорвано" : removed.Count > 0 ? "магия развеяна" : "магии нет";
            Log.Add(Name(sc) + " → " + e.Kind.Name + ": " + what, Palette.Hit);
        }

        /// <summary>Остановка времени на себя — замирают все враги в радиусе.</summary>
        void StopAround(SceneCast sc, Vector2 at, double now)
        {
            int n = 0;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || Geo.Hypot(e.X - at.x, e.Z - at.y) > sc.TimeStop.Radius) continue;
                core.Combat.Enemies.AddState(e, sc.TimeStop.State, now, sc.TimeStop.Seconds);
                n++;
            }
            Log.Add(Name(sc) + ": время встало у " + n + " врагов", Palette.Good);
        }

        /// <summary>Ближайший павший у точки встаёт духом и дерётся за мага: враг или своё существо.</summary>
        void Raise(SceneCast sc, Vector2 at, double now)
        {
            RaiseEffect r = sc.Raise;
            double best = r.Radius, x = 0, z = 0;
            Enemy enemy = null;
            FallenAlly ally = null;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode != EnemyMode.Dead || now - e.DeadAt > r.Memory) continue;
                double d = Geo.Hypot(e.X - at.x, e.Z - at.y);
                if (d >= best) continue;
                best = d;
                enemy = e;
            }
            foreach (FallenAlly a in fallen)
            {
                double d = Geo.Hypot(a.X - at.x, a.Z - at.y);
                if (now - a.At > r.Memory || d >= best) continue;
                best = d;
                ally = a;
                enemy = null;
            }
            Summon spec;
            if (ally != null)
            {
                fallen.Remove(ally);
                spec = Allies.Spirit(ally.Spec, r);
                x = ally.X;
                z = ally.Z;
            }
            else if (enemy != null)
            {
                spec = Allies.Spirit(enemy.Kind, r, core.Kit.WorldRules.Summon);
                x = enemy.X;
                z = enemy.Z;
            }
            else
            {
                Log.Add(Name(sc) + ": рядом нет павших (" + r.Radius + " м)", Palette.Warn);
                return;
            }
            raised.Add(core.Allies.Call(spec, x, z, now, game.AllyEvents));
            Log.Add(spec.Name + " — встал на " + r.Seconds + " с", Palette.Good);
        }

        /// <summary>Запомнить своих павших за кадр (иллюзии и уже поднятые — нет).</summary>
        void RememberFallen(double now)
        {
            foreach (AllyEvent e in game.AllyEvents)
            {
                if (e.Type != AllyEventType.Gone) continue;
                bool spirit = raised.Remove(e.Ally);
                if (e.Why != GoneWhy.Killed || spirit || e.Ally.Spec.Illusion) continue;
                fallen.Add(new FallenAlly { Spec = e.Ally.Spec, X = e.Ally.X, Z = e.Ally.Z, At = now });
                if (fallen.Count > KeepFallen) fallen.RemoveAt(0);
            }
        }

        /// <summary>Перенести мага в точку — туда, где ближе всего можно стоять.</summary>
        void MoveHero(Vector2 at)
        {
            Vec2 p = core.Walker.StandNear(at.x, at.y);
            hero.Teleport(game.OnGround(p.X, p.Z) + Vector3.up * 0.1f);
            Log.Add("Перенос", Palette.Good);
        }

        /// <summary>Точка рядом с at, ближе к магу на meters.</summary>
        Vector2 Beside(Vector2 at, float meters)
        {
            Vector2 to = ToArea(transform.position) - at;
            return to.sqrMagnitude > 1e-6f ? at + to.normalized * Mathf.Min(meters, to.magnitude) : at;
        }

        /// <summary>Практика мастерства (vision §11): место — поверхность, цель — вид врага или «self».</summary>
        void Practice(string chain, string place, string target)
        {
            MagicKit kit = core.Kit;
            int before = Mastery.Stats(Mage, kit.MasteryRules).Level;
            PracticeReport r = Mastery.Practice(Mage, chain, new PracticeCase { Place = place, Target = target }, kit.Book, kit.MasteryRules);
            if (r.MageLevel > before)
            {
                Pool.SetMax(kit.Pool(r.MageLevel).Max, game.Now);
                Log.Add("Уровень мага " + r.MageLevel + " — запас маны больше", Palette.Good);
            }
        }

        // ---------- меч ----------

        /// <summary>
        /// Удар мечом: все враги в дуге Arc на дальности Reach (weapons.json), метки клинка реагируют с целью;
        /// «твёрдые» объекты в той же дуге — тоже (заросли рубятся: props.json → hp).
        /// </summary>
        void Strike(double now)
        {
            Weapon w = core.Sword.Weapon;
            Attempt tired = core.Defense.Spend(w.Stamina, now);
            if (!tired.Ok)
            {
                Log.Add(tired.Why, Palette.Warn);
                return;
            }
            BusyUntil = now + w.SwingTime;
            Vector2 me = ToArea(transform.position);
            Vector3 fwd = Flat(transform.forward);
            double fx = fwd.x, fz = -fwd.z;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                double dx = e.X - me.x, dz = e.Z - me.y, d = Geo.Hypot(dx, dz);
                if (d > w.Reach) continue;
                double cos = d < 1e-6 ? 1 : (dx * fx + dz * fz) / d;
                if (cos < System.Math.Cos(w.Arc * System.Math.PI / 360)) continue;
                var tags = new List<string>(e.Tags);
                tags.AddRange(e.States.Tags);
                StrikeResult hit = core.Sword.Hit(tags);
                e.Hp -= hit.Damage;
                foreach (string add in hit.Adds) core.Combat.Enemies.AddState(e, add, now);
                core.Combat.Enemies.Provoke(e, game.Events);
                Log.Add(w.Name + " → " + e.Kind.Name + ": −" + System.Math.Round(hit.Damage * 10) / 10, Palette.Hit);
            }
            Report(w.Name, core.Ground.Strike(new Vec2(me.x, me.y), new Vec2(fx, fz), w.Reach, w.Arc, tags => core.Sword.Hit(tags), now));
        }
    }
}
