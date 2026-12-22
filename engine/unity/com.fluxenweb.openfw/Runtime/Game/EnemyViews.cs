// Враги в сцене: где они и что делают — считает ядро (Combat.Enemies), здесь только фигуры из combat.json → enemies → parts
// (как web/valley-enemies.js). Фигура собирается один раз на врага; в кадре — только позиция, поворот и цвет.
// Есть модель зверя (CreatureModels: волк, болотник) — вместо фигур она, с клипами по состоянию врага (как steerFoe в песочнице).
//   Повержен — лежит, пока не исчезнет; болотник под водой — не виден; далеко — не рисуется.
//   Замах — фигура приседает, удар по врагу — вспышка белым, подчинён — фиолетовый оттенок, время стоит — серый.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    public class EnemyViews : MonoBehaviour
    {
        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("Дальше этого от камеры враги не рисуются, м")] public float drawDistance = 220f;
        [Tooltip("Сколько длится вспышка от удара, с")] public float flashTime = 0.15f;

        sealed class View
        {
            public Enemy Enemy;
            public GameObject Root;
            public Renderer[] Parts;
            public Color[] Colors;
            public double LastHp;
            public float FlashUntil;
            public int Tint = -1;
            /// <summary>Модель с клипами (null — фигуры): что играет, до какого времени не перебивать, где стоял.</summary>
            public Transform Model;
            public string Clip;
            public double HoldUntil;
            public EnemyMode Mode = EnemyMode.Idle;
            public Vector3 Last;
            public float Speed;
        }

        static readonly Color Charmed = new Color(0.75f, 0.55f, 1f);
        static readonly Color Paused = new Color(0.6f, 0.6f, 0.65f);

        readonly List<View> views = new List<View>();
        MaterialPropertyBlock block;
        bool built;

        void Awake()
        {
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            block = new MaterialPropertyBlock();
        }

        void Update()
        {
            if (game == null || game.Core == null) return;
            if (!built) Build(game.Core.Combat.Enemies.List);
            Camera cam = Camera.main;
            Vector3 eye = cam != null ? cam.transform.position : Vector3.zero;
            float far2 = drawDistance * drawDistance;
            foreach (View v in views) Show(v, eye, far2);
        }

        void Build(List<Enemy> enemies)
        {
            built = true;
            CreatureModels models = FindAnyObjectByType<CreatureModels>();
            foreach (Enemy e in enemies)
            {
                var root = new GameObject("Enemy " + e.Id);
                root.transform.SetParent(transform, false);
                GameObject prefab = models != null ? models.ModelOf(e.Kind.Id) : null;
                if (prefab != null)
                {
                    GameObject g = Instantiate(prefab, root.transform);
                    views.Add(new View { Enemy = e, Root = root, Model = g.transform, Parts = g.GetComponentsInChildren<Renderer>(true), LastHp = e.Hp, Last = game.OnGround(e.X, e.Z) });
                    continue;
                }
                var parts = new List<Renderer>();
                var colors = new List<Color>();
                foreach (PropPart p in e.Kind.Parts)
                {
                    Renderer r = Shapes.Part(p, root.transform);
                    Color c = Shapes.Parse(p.Color);
                    Shapes.Paint(r, block, c, (float)(p.Glow ?? 0));
                    parts.Add(r);
                    colors.Add(c);
                }
                views.Add(new View { Enemy = e, Root = root, Parts = parts.ToArray(), Colors = colors.ToArray(), LastHp = e.Hp });
            }
        }

        void Show(View v, Vector3 eye, float far2)
        {
            Enemy e = v.Enemy;
            Vector3 at = game.OnGround(e.X, e.Z);
            bool dead = e.Mode == EnemyMode.Dead;
            bool visible = e.Surfaced && (at - eye).sqrMagnitude < far2 && !(dead && game.Now - e.DeadAt > 6);
            if (v.Root.activeSelf != visible)
            {
                v.Root.SetActive(visible);
                // Скрытая модель клип забывает — включим заново; и место тоже, чтобы не «побежала» с прошлого.
                v.Clip = null;
                v.Last = at;
            }
            if (!visible) return;

            Transform t = v.Root.transform;
            t.position = at;
            // Yaw ядра — в схеме области (z на юг): лицом к (−sin, −cos); в Unity z на север — поворот на −yaw.
            Quaternion face = Quaternion.Euler(0f, -(float)e.Yaw * Mathf.Rad2Deg, 0f);
            if (v.Model != null)
            {
                t.rotation = face; // падает и замахивается сама модель — клипами
                Animate(v, at);
                Paint(v);
                return;
            }
            t.rotation = dead ? face * Quaternion.Euler(0f, 0f, 90f) : face;
            t.localScale = e.Mode == EnemyMode.Windup ? new Vector3(1.08f, 0.88f, 1.08f) : Vector3.one;

            if (e.Hp < v.LastHp) v.FlashUntil = Time.time + flashTime;
            v.LastHp = e.Hp;
            int tint = Time.time < v.FlashUntil ? 1 : e.Status.Turned ? 2 : e.Status.Paused ? 3 : 0;
            if (tint == v.Tint) return; // цвет записываем, только когда он меняется
            v.Tint = tint;
            for (int i = 0; i < v.Parts.Length; i++)
            {
                Color c = v.Colors[i];
                if (tint == 1) c = Color.white;
                else if (tint == 2) c = Color.Lerp(c, Charmed, 0.6f);
                else if (tint == 3) c = Color.Lerp(c, Paused, 0.7f);
                Shapes.Paint(v.Parts[i], block, c);
            }
        }

        // ---------- модель зверя ----------

        static readonly int Flash = Shader.PropertyToID("_Flash");
        // С какой скорости шаг, а с какой бег, м/с; сколько держится вздрагивание, с — как в песочнице.
        const float WalkFrom = 0.3f, RunFrom = 3.2f, HurtHold = 0.45f;

        /// <summary>Клип по состоянию врага: замах — удар, пал — смерть, ранен — вздрогнул, иначе по скорости.</summary>
        void Animate(View v, Vector3 at)
        {
            Enemy e = v.Enemy;
            double now = game.Now;
            if (Time.deltaTime > 0f) v.Speed = Mathf.Lerp(v.Speed, (at - v.Last).magnitude / Time.deltaTime, 0.3f);
            v.Last = at;
            bool hurt = e.Hp < v.LastHp - 0.5;
            if (e.Hp < v.LastHp) v.FlashUntil = Time.time + flashTime;
            v.LastHp = e.Hp;
            if (e.Mode != v.Mode)
            {
                v.Mode = e.Mode;
                if (e.Mode == EnemyMode.Windup) Play(v, "attack", 0.1f, now, true);
                else if (e.Mode == EnemyMode.Dead) Play(v, "death", 0.15f, now, true);
            }
            if (e.Mode == EnemyMode.Dead || e.Mode == EnemyMode.Windup) return;
            if (hurt)
            {
                Play(v, "hurt", 0.08f, now, true);
                v.HoldUntil = now + HurtHold;
            }
            if (now < v.HoldUntil && v.Clip != "death") return;
            Play(v, v.Speed > RunFrom ? "run" : v.Speed > WalkFrom ? "walk" : e.Mode == EnemyMode.Feed ? "eat" : e.Mode == EnemyMode.Chase ? "alert" : "idle", 0.25f, now, false);
        }

        /// <summary>once — разовый клип с начала: до его конца обычные не перебивают.</summary>
        static void Play(View v, string clip, float fade, double now, bool once)
        {
            if (v.Clip == clip && !once) return;
            v.Clip = clip;
            float length = CreatureClips.Play(v.Model, clip, fade);
            if (once) v.HoldUntil = now + length;
        }

        /// <summary>Вспышка и оттенок состояния — поверх окраса; цвет записываем, только когда он меняется.</summary>
        void Paint(View v)
        {
            Enemy e = v.Enemy;
            int tint = Time.time < v.FlashUntil ? 1 : e.Status.Turned ? 2 : e.Status.Paused ? 3 : 0;
            if (tint == v.Tint) return;
            v.Tint = tint;
            Color c = tint == 2 ? Charmed : tint == 3 ? Paused : Color.white;
            block.Clear();
            block.SetVector(Flash, new Vector4(c.r, c.g, c.b, tint == 0 ? 0f : 0.55f));
            foreach (Renderer r in v.Parts) r.SetPropertyBlock(tint == 0 ? null : block);
        }
    }
}
