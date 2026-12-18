// Призванные существа в сцене (как web/scene.js → makeSummonModel): где они и кого бьют — считает ядро (Allies),
// здесь — фигура из свойств вещества: тяжёлое или твёрдое — голем из блоков, остальное — дух (шар и хвост).
// Цвет — вещества (visual.json → materialColor). Фигуры из пула: существо ушло — фигура ждёт следующего.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    public class AllyViews : MonoBehaviour
    {
        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;

        sealed class View
        {
            public GameObject Root;
            public Renderer[] Parts;
            public bool Golem;
            public string Painted;
            public double LastHp;
            public float FlashUntil;
        }

        readonly Dictionary<string, View> live = new Dictionary<string, View>();
        readonly List<View> freeGolems = new List<View>(), freeSpirits = new List<View>();
        readonly List<string> gone = new List<string>();
        readonly HashSet<string> seen = new HashSet<string>();
        MaterialPropertyBlock block;

        void Awake()
        {
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            block = new MaterialPropertyBlock();
        }

        void Update()
        {
            if (game == null || game.Core == null) return;
            seen.Clear();
            foreach (Ally a in game.Core.Allies.List)
            {
                seen.Add(a.Id);
                View v;
                if (!live.TryGetValue(a.Id, out v)) live[a.Id] = v = Take(IsGolem(a.Spec.Tags));
                Place(v, a);
            }
            gone.Clear();
            foreach (var kv in live) if (!seen.Contains(kv.Key)) gone.Add(kv.Key);
            foreach (string id in gone)
            {
                View v = live[id];
                live.Remove(id);
                v.Root.SetActive(false);
                (v.Golem ? freeGolems : freeSpirits).Add(v);
            }
        }

        void Place(View v, Ally a)
        {
            Transform t = v.Root.transform;
            t.position = game.OnGround(a.X, a.Z);
            t.rotation = Quaternion.Euler(0f, -(float)a.Yaw * Mathf.Rad2Deg, 0f);
            t.localScale = a.Mode == AllyMode.Windup ? new Vector3(1.08f, 0.9f, 1.08f) : Vector3.one;
            if (a.Hp < v.LastHp) v.FlashUntil = Time.time + 0.15f;
            v.LastHp = a.Hp;
            string hex;
            game.Core.Kit.VisualRules.MaterialColor.TryGetValue(a.Spec.Material ?? "", out hex);
            string paint = Time.time < v.FlashUntil ? "#ffffff" : hex ?? "#e7e9ee";
            if (paint == v.Painted) return;
            v.Painted = paint;
            Color c = Shapes.Parse(paint);
            foreach (Renderer r in v.Parts) Shapes.Paint(r, block, c, 0.35f);
        }

        static bool IsGolem(List<string> tags) => tags.Contains("heavy") || tags.Contains("solid");

        View Take(bool golem)
        {
            List<View> free = golem ? freeGolems : freeSpirits;
            View v;
            if (free.Count > 0)
            {
                v = free[free.Count - 1];
                free.RemoveAt(free.Count - 1);
            }
            else v = golem ? Golem() : Spirit();
            v.Root.SetActive(true);
            v.Painted = null;
            v.LastHp = double.MaxValue;
            return v;
        }

        View Golem()
        {
            var root = new GameObject("Ally golem");
            root.transform.SetParent(transform, false);
            var parts = new List<Renderer>
            {
                Part(root, "box", new Vector3(0f, 1.25f, 0f), new Vector3(1.1f, 1.2f, 0.7f)),
                Part(root, "box", new Vector3(0f, 2.1f, 0f), new Vector3(0.6f, 0.5f, 0.55f)),
                Part(root, "box", new Vector3(-0.8f, 1.1f, 0f), new Vector3(0.35f, 1.1f, 0.35f)),
                Part(root, "box", new Vector3(0.8f, 1.1f, 0f), new Vector3(0.35f, 1.1f, 0.35f)),
                Part(root, "box", new Vector3(-0.3f, 0.35f, 0f), new Vector3(0.4f, 0.7f, 0.4f)),
                Part(root, "box", new Vector3(0.3f, 0.35f, 0f), new Vector3(0.4f, 0.7f, 0.4f)),
            };
            return new View { Root = root, Parts = parts.ToArray(), Golem = true };
        }

        View Spirit()
        {
            var root = new GameObject("Ally spirit");
            root.transform.SetParent(transform, false);
            Renderer head = Part(root, "sphere", new Vector3(0f, 1.6f, 0f), Vector3.one);
            Renderer tail = Part(root, "cone", new Vector3(0f, 0.85f, 0f), new Vector3(0.84f, 1.1f, 0.84f));
            tail.transform.localRotation = Quaternion.Euler(180f, 0f, 0f); // хвост остриём вниз
            return new View { Root = root, Parts = new[] { head, tail }, Golem = false };
        }

        static Renderer Part(GameObject root, string shape, Vector3 at, Vector3 size)
        {
            GameObject g = Shapes.Make(shape, shape, Shapes.Lit);
            g.transform.SetParent(root.transform, false);
            g.transform.localPosition = at;
            g.transform.localScale = size;
            return g.GetComponent<Renderer>();
        }
    }
}
