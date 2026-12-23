// Что делают враги — на экране (часть HeroMagic; в песочнице — web/scene-combat.js → handleCombat):
//   каст врага-мага: пока замах — у руки растёт сгусток цвета его заклинания, потом он летит туда, куда прилетело в ядре;
//   подписи: урон во времени (яд, горение), промах, «сбит!», «на вашей стороне».
// Только вид: попал или нет и сколько урона, ядро уже решило (CombatEvent). Вид заклинания — из SceneCast.Visual, как у героя.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        /// <summary>Сгусток у руки врага, пока он колдует.</summary>
        sealed class FoeCharge
        {
            public Enemy From;
            public EnemyCast Spell;
            public Transform Look;
            public double Start;
        }

        /// <summary>Заклинание врага в полёте: за героем, за существом, за врагом — или в точку To (промах).</summary>
        sealed class FoeShot
        {
            public SceneVisual Visual;
            public Transform Look;
            public Vector3 Pos, To;
            public bool AtHero;
            public Ally AtAlly;
            public Enemy AtFoe;
        }

        // Сгусток держится на столько впереди врага, м; начинает расти с такой доли размера.
        const float ChargeAhead = 0.6f, ChargeFrom = 0.25f;

        readonly List<FoeCharge> foeCharges = new List<FoeCharge>();
        readonly List<FoeShot> foeShots = new List<FoeShot>();

        Vector3 FoeHand(Enemy e) => game.OnGround(e.X, e.Z) + Vector3.up * handHeight
            + Quaternion.Euler(0f, -(float)e.Yaw * Mathf.Rad2Deg, 0f) * Vector3.forward * ChargeAhead;

        Vector3 HeroChest() => transform.position + Vector3.up;

        /// <summary>Враг начал каст: видно, что он готовит, — успеть увернуться или сбить.</summary>
        void FoeCharging(Enemy e, double now)
        {
            EnemyCast s = e.Action.Spell;
            if (look == null || s.Scene.Visual == null) return;
            EndCharge(e);
            var c = new FoeCharge { From = e, Spell = s, Start = now, Look = look.Show(s.Scene.Visual, FoeHand(e)) };
            look.Grow(c.Look, ChargeFrom);
            foeCharges.Add(c);
        }

        void EndCharge(Enemy e)
        {
            int i = foeCharges.FindIndex(c => c.From == e);
            if (i < 0) return;
            look.Hide(foeCharges[i].Look);
            foeCharges.RemoveAt(i);
        }

        /// <summary>Заклинание сорвалось с рук: на себя — вспышка, иначе полёт.</summary>
        void FoeCast(CombatEvent ev, double now)
        {
            Enemy e = ev.Enemy;
            EnemyCast s = ev.Spell;
            EndCharge(e);
            if (s.Aim == SpellAim.Self)
            {
                if (look != null) look.Burst(s.Scene.Visual, Chest(e));
                if (s.Support) core.Popups.Amount("heal", e.Id, s.Power, e.X, e.Z, now);
                return;
            }
            Ally ally = ev.Decoy == null ? null : core.Allies.List.Find(a => a.Id == ev.Decoy);
            bool atHero = ev.Decoy == null && ev.Victim == null;
            if (ev.Hit && ally != null && !s.Support) core.Popups.Amount("taken", ally.Id, s.Power, ally.X, ally.Z, now);
            if (!ev.Hit && atHero)
            {
                Vector2 me = ToArea(transform.position);
                core.Popups.Word("dodged", null, me.x, me.y, now);
            }
            if (look == null || s.Scene.Visual == null) return;
            var shot = new FoeShot { Visual = s.Scene.Visual, Pos = FoeHand(e), To = game.OnGround(ev.ToX, ev.ToZ) + Vector3.up };
            if (ev.Hit)
            {
                shot.AtHero = atHero;
                shot.AtAlly = ally;
                shot.AtFoe = ev.Victim;
            }
            shot.Look = look.Show(shot.Visual, shot.Pos);
            foeShots.Add(shot);
        }

        /// <summary>Каждый кадр: сгустки растут у руки, снаряды летят с той же скоростью, что у героя.</summary>
        void FoesTick(float dt, double now)
        {
            if (look == null) return;
            for (int i = foeCharges.Count - 1; i >= 0; i--)
            {
                FoeCharge c = foeCharges[i];
                // Сбит, пал, передумал. (Удачный каст убирает сгусток сам — в FoeCast.)
                if (c.From.Mode != EnemyMode.Windup || c.From.Action == null || c.From.Action.Spell != c.Spell)
                {
                    look.Hide(c.Look);
                    foeCharges.RemoveAt(i);
                    continue;
                }
                Vector3 at = FoeHand(c.From);
                look.Move(c.Look, at, at - Chest(c.From));
                look.Grow(c.Look, Mathf.Lerp(ChargeFrom, 1f, (float)((now - c.Start) / System.Math.Max(0.05, c.Spell.CastTime))));
            }
            for (int i = foeShots.Count - 1; i >= 0; i--)
            {
                FoeShot s = foeShots[i];
                if (s.AtHero) s.To = HeroChest();
                else if (s.AtAlly != null) s.To = game.OnGround(s.AtAlly.X, s.AtAlly.Z) + Vector3.up;
                else if (s.AtFoe != null) s.To = Chest(s.AtFoe);
                Vector3 dir = s.To - s.Pos;
                s.Pos = Vector3.MoveTowards(s.Pos, s.To, (float)core.FlightSpeed * dt);
                if ((s.To - s.Pos).sqrMagnitude > 0.01f)
                {
                    look.Move(s.Look, s.Pos, dir);
                    continue;
                }
                look.Hide(s.Look);
                look.Burst(s.Visual, s.To);
                foeShots.RemoveAt(i);
            }
        }

        /// <summary>Удар врага: промах, урон существу или другому врагу. Урон герою пишет HeroHit.</summary>
        void FoeStruck(CombatEvent ev, double now)
        {
            if (!ev.Hit)
            {
                core.Popups.Word("miss", null, ev.Enemy.X, ev.Enemy.Z, now);
                return;
            }
            if (ev.Victim != null)
            {
                core.Popups.Amount("ally", ev.Victim.Id, ev.Amount, ev.Victim.X, ev.Victim.Z, now);
                return;
            }
            Ally ally = ev.Decoy == null ? null : core.Allies.List.Find(a => a.Id == ev.Decoy);
            if (ally != null) core.Popups.Amount("taken", ally.Id, ev.Amount, ally.X, ally.Z, now);
        }

        /// <summary>Урон во времени: яд, горение, место в огне. Enemy = null — по герою.</summary>
        void Smoulder(CombatEvent ev, double now)
        {
            if (ev.Enemy != null)
            {
                core.Popups.Amount("dot", ev.Enemy.Id, ev.Amount, ev.Enemy.X, ev.Enemy.Z, now);
                return;
            }
            Vector2 me = ToArea(transform.position);
            core.Popups.Amount("dot", "hero", ev.Amount, me.x, me.y, now);
        }
    }
}
