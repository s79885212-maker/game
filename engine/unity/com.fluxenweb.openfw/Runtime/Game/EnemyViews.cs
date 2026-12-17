// Враги в сцене: где они и что делают — считает ядро (Combat.Enemies), здесь только фигуры из combat.json → enemies → parts
// (как web/valley-enemies.js). Фигура собирается один раз на врага; в кадре — только позиция, поворот и цвет.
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
            foreach (Enemy e in enemies)
            {
                var root = new GameObject("Enemy " + e.Id);
                root.transform.SetParent(transform, false);
                var parts = new List<Renderer>();
                var colors = new List<Color>();
                foreach (PropPart p in e.Kind.Parts)
                {
                    GameObject g = Shapes.Make(p.Shape, p.Shape, Shapes.Lit);
                    g.transform.SetParent(root.transform, false);
                    float sy = (float)p.Size[1];
                    // В данных фигура стоит на y (низ), а примитив Unity — центром; z в файле — на юг.
                    g.transform.localPosition = new Vector3((float)(p.X ?? 0), (float)(p.Y ?? 0) + sy / 2f, -(float)(p.Z ?? 0));
                    g.transform.localScale = new Vector3((float)p.Size[0], sy, (float)p.Size[2]);
                    Renderer r = g.GetComponent<Renderer>();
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
            if (v.Root.activeSelf != visible) v.Root.SetActive(visible);
            if (!visible) return;

            Transform t = v.Root.transform;
            t.position = at;
            // Yaw ядра — в схеме области (z на юг): лицом к (−sin, −cos); в Unity z на север — поворот на −yaw.
            Quaternion face = Quaternion.Euler(0f, -(float)e.Yaw * Mathf.Rad2Deg, 0f);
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
    }
}
