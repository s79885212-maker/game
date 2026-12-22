// Воин в игре: приёмы оружия (F Z H и ЛКМ), смена оружия (цифры), рывок (C), блок (X, пока держат), броня (B), ярость (M),
// зачарование клинка. Третья часть HeroMagic; порядок и числа — как в песочнице (web/app.js → doStrike, scene.js → dodge, setBlock).
// Все правила — в ядре (HeroArms, Defense, Weapons, Inner, Enchanting), клавиши — data/warrior.json → keys; здесь ввод, поиск целей
// в дуге и строки журнала.
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        /// <summary>Предметов мага в игре пока нет — руки считаются по одному оружию (посох — фокус сам).</summary>
        static readonly string[] NoItems = new string[0];

        // Больше этого — не «цифра», а опечатка в данных: оружия на цифрах 1–9, как в песочнице.
        const int WeaponKeys = 9;

        /// <summary>«KeyF» → «F», «Digit1» → «1».</summary>
        static string KeyName(string code) => code.Replace("Key", "").Replace("Digit", "");

        static string KeyName(List<string> codes)
        {
            var names = new List<string>(codes.Count);
            foreach (string c in codes) names.Add(KeyName(c));
            return string.Join(" ", names);
        }

        // ---------- каждый кадр ----------

        /// <summary>Ярость воина: мана уходит, здоровье возвращается, усиление держится (HeroArms.Tick).</summary>
        void WarriorTick(double now)
        {
            string off = Arms.Tick(now, Time.deltaTime, Pool, core.Combat.Hero);
            if (off != null) Log.Add(off, Palette.Warn);
        }

        /// <summary>Клавиши воина. can — можно действовать (жив, не оглушён, не занят кастом или замахом).</summary>
        void WarriorInput(double now, bool can)
        {
            WarriorKeys k = core.Keys;
            OpenFW.World.Hero h = core.Combat.Hero;
            Defense d = core.Defense;
            bool stands = h.Alive && h.Status.Act && !h.Status.Paused;

            // Блок — пока держат клавишу; не колдуя и не замахиваясь. Оглушили или убили — опускается сам.
            bool wantBlock = stands && charging == null && now >= BusyUntil && HeroInput.Held(k.Block);
            if (wantBlock && !d.Blocking) d.BlockUp(now);
            else if (!wantBlock && d.Blocking) d.BlockDown(now);

            if (!h.Alive) return;
            if (HeroInput.Pressed(k.Armor)) NextArmor(now);
            if (HeroInput.Pressed(k.Inner)) ToggleInner(now);
            IReadOnlyList<Weapon> list = core.Kit.WeaponList;
            for (int i = 0; i < list.Count && i < WeaponKeys; i++)
            {
                if (HeroInput.Pressed("Digit" + (i + 1))) TakeWeapon(list[i]);
            }
            if (stands && charging == null && HeroInput.Pressed(k.Dodge)) Dodge(now);

            if (!can || charging != null) return;
            if (HeroInput.Strike()) Strike(0, now);
            else
            {
                for (int i = 0; i < k.Moves.Count; i++)
                {
                    if (HeroInput.Pressed(k.Moves[i])) Strike(i, now);
                }
            }
        }

        // ---------- рывок, броня, ярость, оружие ----------

        /// <summary>Рывок по WASD (без направления — назад): неуязвимость на время dodge.invuln считает Defense.</summary>
        void Dodge(double now)
        {
            Attempt r = core.Defense.Dodge(now);
            if (!r.Ok)
            {
                Log.Add("Рывок: " + r.Why, Palette.Warn);
                return;
            }
            Vector3 dir = hero.InputDirection();
            if (dir.sqrMagnitude < 0.01f) dir = -Flat(transform.forward);
            hero.Dash(dir, (float)core.Warrior.DodgeDistance, (float)core.Warrior.DodgeTime);
        }

        void NextArmor(double now)
        {
            ArmorDef a = Arms.NextArmor(now);
            var sb = new StringBuilder();
            sb.Append("Броня «").Append(a.Name).Append("»: физический урон ×").Append(a.Physical)
              .Append(", скорость ×").Append(a.Move).Append(", выносливость растёт ×").Append(a.StaminaRegen);
            List<string> tags = core.Defense.ArmorTags();
            for (int i = 0; i < tags.Count; i++) sb.Append(i == 0 ? " · " : ", ").Append(core.Kit.TagName(tags[i]));
            Log.Add(sb.ToString(), Palette.Info);
        }

        /// <summary>Ярость воина вкл/выкл (warrior.json → inner): пока горит — мана уходит каждую секунду.</summary>
        void ToggleInner(double now)
        {
            if (Arms.InnerOn)
            {
                Arms.SetInner(false, now);
                Log.Add("Ярость погасла: мана больше не тратится", Palette.Info);
                return;
            }
            Arms.SetInner(true, now);
            BodyBoost b = Arms.Boost;
            Log.Add("Ярость: −" + core.Warrior.Inner.Drain + " маны/с · скорость ×" + Round2(b.Move) + " · здоровье +" + Round2(b.Hp)
                + "/с · выносливость ×" + Round2(b.StaminaRegen) + " · удары сильнее", Palette.Good);
        }

        static double Round2(double x) => System.Math.Round(x * 100) / 100;

        /// <summary>Взять оружие (цифра): им бьют и держат блок; двуручное без посоха — колдовать труднее.</summary>
        void TakeWeapon(Weapon w)
        {
            if (w.Id == Arms.Weapon.Weapon.Id || !Arms.SetWeapon(w.Id)) return;
            core.Held = Arms.Weapon;
            MagicKit kit = core.Kit;
            Log.Add(Weapons.Describe(w, kit.TagName), Palette.Info);
            ArmsBonus bonus = Arms.Arms.Bonus(Arms.Weapon.Kind.Id);
            List<string> keyNames = core.Keys.Moves;
            for (int i = 0; i < Arms.Weapon.Kind.Moves.Count; i++)
            {
                MoveUse use = Arms.Weapon.Use(i, bonus);
                string key = i < keyNames.Count ? KeyName(keyNames[i]) : "?";
                Log.Add(key + " — " + use.Name + ": урон " + use.Damage + ", сил " + use.Stamina + ", " + use.Time + " с"
                    + (use.Ranged ? ", стрела " + use.Reach + " м" : use.Arc >= 360 ? ", вокруг" : "")
                    + (use.Push != 0 ? ", отбрасывает " + use.Push + " м" : ""), Palette.Info);
            }
            Gear gear = kit.GearFor(w.Id, NoItems);
            if (gear.BusyHands != null) Log.Add("Руки заняты: " + gear.BusyHands, Palette.Warn);
        }

        /// <summary>Тело выросло или вид оружия вырос — коротко в журнал.</summary>
        void Defended(DefenseOutcome outcome, double now)
        {
            if (Arms.Defended(outcome, now)) Log.Add("Тело: " + Arms.BodyLevel + " ур. — выносливость больше, ярость сильнее", Palette.Good);
        }

        // ---------- зачарование клинка ----------

        /// <summary>«На оружие»: заклинание легло на клинок, удары берут его метки и состояния, пока оно держится.</summary>
        void Imbue(SceneCast sc, string chain, double now, CastFacts facts)
        {
            OpenFW.Spell.Enchant e = sc.Enchant;
            if (e == null)
            {
                Log.Add(Name(sc) + ": зачаровать нечем — клинок не изменился", Palette.Info);
                return;
            }
            Arms.SetEnchant(e, now);
            enchantColor = sc.Visual != null ? sc.Visual.Color : null;
            var sb = new StringBuilder();
            sb.Append("Клинок: ").Append(e.Name).Append(" · +").Append(e.Bonus).Append(" к удару");
            for (int i = 0; i < e.Tags.Count; i++) sb.Append(i == 0 ? " · " : ", ").Append(core.Kit.TagName(e.Tags[i]));
            sb.Append(" · ").Append(e.Seconds).Append(" с");
            Log.Add(sb.ToString(), Palette.Good);
            Practice(chain, Place(transform.position), "клинок", facts);
        }

        // Цвет зачарования (по веществу заклинания): взмах светится им, пока клинок зачарован.
        string enchantColor;
        // Цвет последнего удара: искры на цели того же цвета, что и взмах.
        Color strikeColor;

        // ---------- удар ----------

        /// <summary>
        /// Приём номер slot (0 — обычный удар) оружия в руке: ближний задевает всех в дуге перед магом (360° — вокруг) и
        /// «твёрдые» объекты там же; стрела — одну цель впереди. Метки клинка реагируют с целью, зачарование и ярость — сверху.
        /// </summary>
        void Strike(int slot, double now)
        {
            MoveUse use = Arms.Prepare(slot, now, Pool.Energy(now));
            if (use == null || core.Defense.Blocking) return;
            // Удар стоит выносливости (weapons.json → stamina) и, под яростью, немного маны.
            Attempt tired = core.Defense.Spend(use.Stamina, now);
            if (!tired.Ok)
            {
                Log.Add(tired.Why, Palette.Warn);
                return;
            }
            if (use.Mana > 0) Pool.Spend(use.Mana, now);
            BusyUntil = now + use.Time;
            hero.Face(hero.LookDir);
            Vector2 me = ToArea(transform.position);
            Vector3 fwd = Flat(transform.forward);
            double fx = fwd.x, fz = -fwd.z;
            var hits = new List<HitRecord>();
            // Цвет вида: зачарование, иначе свечение оружия, иначе общий (strikeLook.slash.color).
            Color tint = Shapes.Parse(SlashShape.Color(Arms.EnchantNow(now) != null ? enchantColor : null, Arms.Weapon.Weapon.Glow, core.Warrior.Slash));
            strikeColor = tint;

            if (use.Ranged)
            {
                Enemy target = Arrow(me, fx, fz, use);
                Animal prey = target == null ? NearestWild(fwd, use.Reach, use.Arc) : null;
                Vector3 from = transform.position + Vector3.up * slash.ArrowHeight;
                if (target != null)
                {
                    HitFoe(use, target, me, now, hits);
                    slash.Arrow(from, Chest(target), tint);
                }
                else if (prey != null)
                {
                    slash.Arrow(from, Chest(prey), tint);
                    HitWild(use, prey, hits);
                }
                else
                {
                    Log.Add(use.Name + ": стрела ушла в пустоту", Palette.Info);
                    slash.Arrow(from, from + fwd * (float)use.Reach, tint);
                }
            }
            else
            {
                slash.Swing(transform.position, fwd, use.Reach, use.Arc, tint);
                double cosHalf = System.Math.Cos(use.Arc * System.Math.PI / 360);
                foreach (Enemy e in core.Combat.Enemies.List)
                {
                    if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                    double dx = e.X - me.x, dz = e.Z - me.y, d = Geo.Hypot(dx, dz);
                    if (d > use.Reach + MeleeSlack) continue;
                    if (d > 0.3 && use.Arc < 360 && (dx * fx + dz * fz) / d < cosHalf) continue;
                    HitFoe(use, e, me, now, hits);
                }
                StrikeWild(use, fwd, hits);
                // Заросли рубятся, пламенный клинок поджигает дерево (props.json → hp).
                ImpactReport place = core.Ground.Strike(new Vec2(me.x, me.y), new Vec2(fx, fz), use.Reach, System.Math.Min(use.Arc, 359), tags => use.Hit(tags), now);
                Report(Arms.Weapon.Weapon.Name, place);
                if (place.Object) hits.Add(new HitRecord { Target = "object", What = place.Surface, Move = use.Move.Id });
            }

            // Мастерство вида: опыт за попадания (по воздуху — ноль), разные цели и приёмы — больше.
            ArmsReport report = Arms.Record(use, hits, now);
            if (report.Gain.LevelUp)
                Log.Add(report.KindName + ": мастерство " + report.Gain.Level + " — приёмы сильнее, дешевле и быстрее", Palette.Good);
            if (report.BodyLevelUp)
                Log.Add("Тело: " + report.BodyLevel + " ур. — выносливость больше, ярость сильнее", Palette.Good);
        }

        // Запас дальности у ближнего удара: цель считается, пока её центр не дальше reach + это, м (как в песочнице).
        const double MeleeSlack = 0.45;

        /// <summary>Ближайший враг впереди в пределах reach и ширины приёма (стрела берёт одну цель).</summary>
        Enemy Arrow(Vector2 me, double fx, double fz, MoveUse use)
        {
            double minCos = System.Math.Cos(use.Arc * System.Math.PI / 360);
            Enemy best = null;
            double bestD = use.Reach;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                double dx = e.X - me.x, dz = e.Z - me.y, d = Geo.Hypot(dx, dz);
                if (d > bestD || d < 1e-6 || (dx * fx + dz * fz) / d < minCos) continue;
                best = e;
                bestD = d;
            }
            return best;
        }

        /// <summary>Удар по одному врагу: урон и реакции меток из use.Hit, состояния, толчок, журнал, запись для мастерства.</summary>
        void HitFoe(MoveUse use, Enemy e, Vector2 me, double now, List<HitRecord> hits)
        {
            var tags = new List<string>(e.Tags);
            tags.AddRange(e.States.Tags);
            StrikeResult res = use.Hit(tags);
            Enemies enemies = core.Combat.Enemies;
            e.Hp -= res.Damage;
            core.Popups.Amount("hit", e.Id, res.Damage, e.X, e.Z, now);
            foreach (TagReaction r in res.Reactions) core.Popups.Word("react", r.Name + "!", e.X, e.Z, now);
            foreach (string add in res.Adds) enemies.AddState(e, add, now);
            if (use.Push != 0) enemies.Push(e, me.x, me.y, use.Push);
            enemies.Provoke(e, game.Events);
            string what = Arms.Weapon.Weapon.Name + ": " + use.Name + " → " + e.Kind.Name + ": −" + System.Math.Round(res.Damage * 10) / 10;
            if (res.Reactions.Count > 0)
            {
                var names = new List<string>(res.Reactions.Count);
                foreach (TagReaction r in res.Reactions) names.Add(r.Name);
                what += " · " + string.Join(", ", names);
            }
            Log.Add(what, Palette.Hit);
            slash.Spark(Chest(e), strikeColor);
            hits.Add(new HitRecord { Target = "enemy", What = e.Kind.Id, Move = use.Move.Id });
        }
    }
}
