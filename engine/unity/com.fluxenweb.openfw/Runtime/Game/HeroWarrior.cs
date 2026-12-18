// Воин в игре (этапы О1, О2, О4): клавиши — warrior.json → keys, числа — ядро.
//   ЛКМ и приёмы (moves: F Z H) — KitWeapon.Use: урон, выносливость, время, дальность, дуга, толчок, состояние;
//   рывок (C) — Defense.Dodge: неуязвимость считает бой, здесь — сам рывок на DodgeDistance за DodgeTime;
//   блок (X, держать) — Defense.BlockUp/BlockDown; броня (B) — по кругу warrior.json → armor;
//   усиление воина (M) — WarriorInner.Step тратит ману каждую секунду, Body — тело сильнее, Inner.Empower — удар.
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(50)]
    [RequireComponent(typeof(HeroMagic))]
    public class HeroWarrior : MonoBehaviour
    {
        HeroController hero;
        HeroMagic magic;
        Grimoire grimoire;
        GameWorld game;
        GameCore core;
        int armorNo;
        Vector3 dashDir;
        float dashLeft;
        // Одно усиление на всё время, пока горит: Defense.SetBoost сравнивает по ссылке, новое каждый кадр сбивало бы выносливость.
        BodyBoost boost;

        /// <summary>Горит ли усиление воина (ярость).</summary>
        public bool InnerOn { get; private set; }
        /// <summary>Сила усиления: warrior.json → inner.power при уровне тела 0 (рост тела — позже).</summary>
        public double Power => core != null ? core.Warrior.Inner.Power(0) : 0;

        void Awake()
        {
            hero = GetComponent<HeroController>();
            magic = GetComponent<HeroMagic>();
            grimoire = GetComponent<Grimoire>();
        }

        void Update()
        {
            if (core == null)
            {
                game = magic.game;
                if (game == null || game.Core == null || magic.Pool == null) return;
                core = game.Core;
                armorNo = Mathf.Max(0, core.Warrior.Armor.FindIndex(a => a.Id == core.Defense.Armor.Id));
                magic.Log.Add("Воин: ЛКМ/" + Keys() + " — приёмы, " + Key(core.DodgeKey) + " — рывок, " + Key(core.BlockKey) +
                    " — блок, " + Key(core.ArmorKey) + " — броня, " + Key(core.InnerKey) + " — усиление.", Palette.Info);
            }
            double now = game.Now;
            OpenFW.World.Hero h = core.Combat.Hero;
            Inner(now, h);
            Dash();

            bool free = magic.CanAct() && !magic.Charging;
            // Блок держится, пока нажата клавиша; оглушённый, мёртвый и колдующий не держит.
            bool block = free && HeroInput.Held(core.BlockKey);
            if (block && !core.Defense.Blocking) core.Defense.BlockUp(now);
            else if (!block && core.Defense.Blocking) core.Defense.BlockDown(now);

            if (HeroInput.Pressed(core.ArmorKey)) NextArmor(now);
            if (HeroInput.Pressed(core.InnerKey)) SetInner(!InnerOn, InnerOn ? "Усиление погасло" : "Усиление воина: −" + core.Warrior.Inner.Drain + " маны/с");
            if (!free || core.Defense.Blocking) return;
            if (HeroInput.Pressed(core.DodgeKey)) Dodge(now);
            else if (HeroInput.Strike() && (grimoire == null || !grimoire.Open)) Move(0); // клик по гримуару — не удар
            else
            {
                for (int i = 0; i < core.MoveKeys.Count; i++)
                {
                    if (HeroInput.Pressed(core.MoveKeys[i])) { Move(i); break; }
                }
            }
        }

        // ---------- удары ----------

        /// <summary>Приём номер slot (0 — обычный удар) по всем врагам в дуге. false — сейчас нельзя.</summary>
        public bool Move(int slot)
        {
            if (core == null || !magic.CanAct() || magic.Charging || core.Defense.Blocking) return false;
            double now = game.Now;
            MoveUse use = core.Sword.Use(slot);
            if (use == null) return false;
            if (InnerOn)
            {
                MoveUse strong = OpenFW.Spell.Inner.Empower(use, core.Warrior.Inner.Strike, Power);
                if (magic.Pool.Energy(now) >= strong.Mana) use = strong; // маны мало — удар обычный
            }
            Attempt tired = core.Defense.Spend(use.Stamina, now);
            if (!tired.Ok)
            {
                magic.Log.Add(tired.Why, Palette.Warn);
                return false;
            }
            if (use.Mana > 0) magic.Pool.Spend(use.Mana, now);
            magic.BusyUntil = now + use.Time;

            Vector2 me = game.Data.ToArea(transform.position);
            Vector3 fwd = transform.forward;
            fwd.y = 0f;
            fwd.Normalize();
            double fx = fwd.x, fz = -fwd.z, minCos = System.Math.Cos(use.Arc * System.Math.PI / 360);
            int hits = 0;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                double dx = e.X - me.x, dz = e.Z - me.y, d = Geo.Hypot(dx, dz);
                if (d > use.Reach) continue;
                if (d > 1e-6 && (dx * fx + dz * fz) / d < minCos) continue;
                var tags = new System.Collections.Generic.List<string>(e.Tags);
                tags.AddRange(e.States.Tags);
                StrikeResult hit = use.Hit(tags);
                e.Hp -= hit.Damage;
                foreach (string add in hit.Adds) core.Combat.Enemies.AddState(e, add, now);
                if (use.Push > 0) core.Combat.Enemies.Push(e, me.x, me.y, use.Push);
                core.Combat.Enemies.Provoke(e, game.Events);
                string line = use.Name + " → " + e.Kind.Name + ": −" + System.Math.Round(hit.Damage * 10) / 10;
                if (hit.Reactions.Count > 0) line += " · " + string.Join(", ", hit.Reactions.ConvertAll(r => r.Name));
                magic.Log.Add(line, Palette.Hit);
                hits++;
            }
            if (hits == 0) magic.Log.Add(use.Name + ": мимо", Palette.Info);
            return true;
        }

        // ---------- защита ----------

        /// <summary>Рывок по WASD (без направления — назад). false — нельзя (выносливость, перезарядка).</summary>
        public bool Dodge(double now)
        {
            Attempt r = core.Defense.Dodge(now);
            if (!r.Ok)
            {
                magic.Log.Add("Рывок: " + r.Why, Palette.Warn);
                return false;
            }
            Vector2 input = HeroInput.Move();
            Transform eye = Camera.main != null ? Camera.main.transform : transform;
            Vector3 f = eye.forward, rt = eye.right;
            f.y = 0f;
            rt.y = 0f;
            dashDir = input.sqrMagnitude > 0.01f ? (f.normalized * input.y + rt.normalized * input.x).normalized : -transform.forward;
            dashDir.y = 0f;
            dashLeft = (float)core.Warrior.DodgeDistance;
            return true;
        }

        void Dash()
        {
            if (dashLeft <= 0f) return;
            float speed = (float)(core.Warrior.DodgeDistance / System.Math.Max(0.05, core.Warrior.DodgeTime));
            float step = Mathf.Min(dashLeft, speed * Time.deltaTime);
            dashLeft -= step;
            hero.Push(dashDir * step);
        }

        void NextArmor(double now)
        {
            var list = core.Warrior.Armor;
            armorNo = (armorNo + 1) % list.Count;
            ArmorDef a = core.Defense.SetArmor(list[armorNo].Id, now);
            var tags = core.Defense.ArmorTags();
            magic.Log.Add("Броня: " + a.Name + " — физический урон ×" + a.Physical + ", скорость ×" + a.Move +
                (tags.Count > 0 ? " · " + string.Join(", ", tags.ConvertAll(core.Kit.TagName)) : ""), Palette.Info);
        }

        // ---------- усиление воина ----------

        void Inner(double now, OpenFW.World.Hero h)
        {
            if (InnerOn && !h.Alive) SetInner(false, "Усиление погасло");
            InnerDrain drain = core.Warrior.Inner.Step(InnerOn, magic.Pool.Energy(now), Time.deltaTime);
            if (drain.Spend > 0) magic.Pool.Spend(drain.Spend, now);
            if (InnerOn && !drain.On) SetInner(false, drain.Why);
            BodyBoost body = InnerOn ? boost : null;
            core.Defense.SetBoost(body, now);
            if (body != null) h.Heal(body.Hp * Time.deltaTime);
        }

        void SetInner(bool on, string why)
        {
            if (on == InnerOn) return;
            InnerOn = on;
            boost = on ? core.Warrior.Inner.Body(Power) : null;
            if (!string.IsNullOrEmpty(why)) magic.Log.Add(why, on ? Palette.Good : Palette.Info);
        }

        string Keys() => string.Join(" ", core.MoveKeys.ConvertAll(Key));

        static string Key(string code) => string.IsNullOrEmpty(code) ? "?" : code.Replace("Key", "");
    }
}
