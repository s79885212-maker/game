// Мирные звери как цели: заклинание и оружие попадают по росоленям и мохоспинам, павшие (и враги) роняют добычу.
// Правила — в ядре (Fauna.Hurt: панцирь, бегство стада; Loot: бросок и сумка), зверей ведёт CreatureLife.
// Как web/scene.js → setHp и handleWild. Враг впереди всегда важнее зверя: наводимся на зверя, только если врага нет.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        // Середина зверя над землёй, м (у врагов — метр).
        const float WildChest = 0.8f;

        CreatureLife wild;
        /// <summary>Сколько раз пал каждый враг: каждый раз своя добыча.</summary>
        readonly Dictionary<string, int> enemyDeaths = new Dictionary<string, int>();

        void WildInit()
        {
            wild = FindAnyObjectByType<CreatureLife>();
            if (wild == null) return;
            wild.OnFauna += OnFauna;
            wild.OnLoot += OnLoot;
        }

        void OnDestroy()
        {
            if (wild == null) return;
            wild.OnFauna -= OnFauna;
            wild.OnLoot -= OnLoot;
        }

        // ---------- поиск ----------

        /// <summary>Живые звери (пусто — зверей в сцене нет или ещё не ожили).</summary>
        IEnumerable<Animal> Herd()
        {
            if (wild == null || wild.Core == null) yield break;
            foreach (Animal a in wild.Core.List) if (a.Mode != "dead") yield return a;
        }

        Vector3 Chest(Animal a) => wild.PlaceOf(a) + Vector3.up * WildChest;

        /// <summary>Ближайший зверь впереди: в конусе cone градусов и не дальше range.</summary>
        Animal NearestWild(Vector3 dir, double range, double cone)
        {
            double minCos = System.Math.Cos(cone * System.Math.PI / 360);
            Animal best = null;
            foreach (Animal a in Herd())
            {
                double d, cos;
                Bearing(a, dir, out d, out cos);
                if (d > range || d < 1e-6 || cos < minCos) continue;
                best = a;
                range = d;
            }
            return best;
        }

        /// <summary>Зверь на линии взгляда — те же правила, что OnLine у врагов.</summary>
        Animal WildOnLine(Vector3 hand, Vector3 dir)
        {
            Vector3 flat = Flat(dir);
            float radius = (float)core.AimRadius, best = (float)core.FlightRange;
            Animal found = null;
            foreach (Animal a in Herd())
            {
                Vector3 to = Chest(a) - hand;
                float along = Vector3.Dot(to, flat);
                if (along <= 0f || along >= best) continue;
                Vector3 side = to - flat * along;
                side.y = 0f;
                if (side.magnitude > radius || Vector3.Angle(dir, to) > (float)core.Cone / 2f) continue;
                if (Trace(hand, to, Mathf.Max(0f, to.magnitude - radius)).Hit) continue;
                found = a;
                best = along;
            }
            return found;
        }

        /// <summary>Зверь, которого касается точка полёта.</summary>
        Animal TouchingWild(Vector3 p, float radius)
        {
            foreach (Animal a in Herd())
            {
                if (Geo.Hypot(a.X - p.x, a.Z - p.z) <= radius && p.y <= wild.PlaceOf(a).y + TouchHeight) return a;
            }
            return null;
        }

        /// <summary>Расстояние до зверя и косинус угла между ним и направлением dir.</summary>
        void Bearing(Animal a, Vector3 dir, out double d, out double cos)
        {
            double dx = a.X - transform.position.x, dz = a.Z - transform.position.z;
            d = Geo.Hypot(dx, dz);
            cos = d < 1e-6 ? 1 : (dx * dir.x + dz * dir.z) / d;
        }

        // ---------- попадания ----------

        /// <summary>Заклинание долетело до зверя: урон или лечение, реакции меток, состояния и след на земле.</summary>
        void HitWild(Flight f, Animal a, double now)
        {
            SceneCast sc = f.Cast;
            Vector3 scene = wild.PlaceOf(a);
            Vector2 at = ToArea(scene);
            string place = Place(scene);
            if (look != null) look.Burst(sc.Visual, Chest(a));
            if (!Special(sc, at, null, now))
            {
                if (sc.Teleport) MoveHero(Beside(at, 1.5f));
                WoundWild(sc, a, at, now);
                if (sc.Impact != null) Reacted(f.Facts, core.Ground.Cast(sc.Impact, new Vec2(at.x, at.y), GameWorld.AreaDir(f.Dir), now));
            }
            Practice(f.Chain, place, a.Species, f.Facts);
        }

        void WoundWild(SceneCast sc, Animal a, Vector2 at, double now)
        {
            MagicKit kit = core.Kit;
            var tags = new List<string>(a.Tags);
            tags.AddRange(a.States.Tags);
            SceneBet bet = Scene.Bet(sc, kit.WorldRules, tags);
            double bonus = 0;
            var states = new List<string>();
            foreach (TagReaction r in kit.React(sc.Impact != null ? sc.Impact.Tags : new List<string>(), tags))
            {
                bonus += r.PowerBonus;
                core.Popups.Word("react", r.Name + "!", at.x, at.y, now);
                states.AddRange(r.Adds);
            }
            double amount = System.Math.Round((sc.PowerPerTarget + bonus) * bet.Mul * 10) / 10;
            if (Scene.Kinds(sc).Contains("support"))
            {
                a.Hp = System.Math.Min(a.MaxHp, a.Hp + amount);
                core.Popups.Amount("heal", a.Id, amount, at.x, at.y, now);
            }
            else wild.Hurt(a, amount, transform.position);
            foreach (string s in states) wild.AddState(a, s);
            foreach (string s in sc.Applies)
            {
                // Подчинять мирных незачем: драться они не умеют.
                if (sc.Charm != null && s == sc.Charm.State) continue;
                wild.AddState(a, s, sc.TimeStop != null && s == sc.TimeStop.State ? sc.TimeStop.Seconds : (double?)null);
            }
            Log.Add(Name(sc) + " → " + wild.NameOf(a), Palette.Hit);
        }

        /// <summary>Ближний удар: все звери в дуге перед героем.</summary>
        void StrikeWild(MoveUse use, Vector3 dir, List<HitRecord> hits)
        {
            double cosHalf = System.Math.Cos(use.Arc * System.Math.PI / 360);
            foreach (Animal a in Herd())
            {
                double d, cos;
                Bearing(a, dir, out d, out cos);
                if (d > use.Reach + MeleeSlack || (d > 0.3 && use.Arc < 360 && cos < cosHalf)) continue;
                HitWild(use, a, hits);
            }
        }

        /// <summary>Удар оружием по одному зверю: урон и состояния из реакций клинка.</summary>
        void HitWild(MoveUse use, Animal a, List<HitRecord> hits)
        {
            var tags = new List<string>(a.Tags);
            tags.AddRange(a.States.Tags);
            StrikeResult res = use.Hit(tags);
            slash.Spark(Chest(a), strikeColor);
            wild.Hurt(a, res.Damage, transform.position);
            foreach (string s in res.Adds) wild.AddState(a, s);
            Log.Add(Arms.Weapon.Weapon.Name + ": " + use.Name + " → " + wild.NameOf(a), Palette.Hit);
            hits.Add(new HitRecord { Target = "enemy", What = a.Species, Move = use.Move.Id });
        }

        // ---------- события ----------

        void OnFauna(FaunaEvent e)
        {
            if (core == null) return;
            Animal a = e.Animal;
            Vector2 at = ToArea(new Vector3((float)a.X, 0f, (float)a.Z));
            double now = game.Now;
            switch (e.Type)
            {
                case "hurt":
                case "dot":
                    core.Popups.Amount("hit", a.Id, e.Amount, at.x, at.y, now);
                    break;
                case "hide":
                    core.Popups.Word("react", "в панцирь", at.x, at.y, now);
                    break;
                case "die":
                    bool eaten = e.By == "predator";
                    core.Popups.Word("dead", eaten ? "добыча волков" : null, at.x, at.y, now);
                    if (!eaten) Log.Add(wild.NameOf(a) + " повержен", Palette.Good);
                    break;
            }
        }

        void OnLoot(LootEvent e)
        {
            if (e.Type == "pickup") Log.Add("Добыча: " + wild.Loot.NameOf(e.Drop.Item) + " ×" + e.Taken, Palette.Good);
        }

        /// <summary>Враг пал: добыча по его виду (loot.json → tables).</summary>
        void EnemyLoot(Enemy e)
        {
            if (wild == null || wild.Loot == null) return;
            int n;
            enemyDeaths.TryGetValue(e.Id, out n);
            enemyDeaths[e.Id] = n + 1;
            wild.DropLoot(e.Kind.Id, e.Id, n, game.OnGround(e.X, e.Z));
        }
    }
}
