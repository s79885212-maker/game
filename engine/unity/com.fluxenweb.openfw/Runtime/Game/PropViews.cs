// Объекты, изменённые магией или мечом: что с ними стало, решает ядро (GroundMagic: состояние и props.json → becomes),
// здесь — только показать.
//   Вид сменился («дверь» → «открытая дверь», сосна → пень) — свой объект прячется, на его месте модель нового вида (PropInfo.becomes) или фигуры;
//   объекта больше нет (сгоревшие заросли) — просто прячется вместе с коллайдером; вернулся — снова виден.
//   Вид прежний, но есть состояние (горит, под током) — знак цвета состояния: светящееся — конус-пламя, прочее — круг.
// Объекты сцены ищутся по PropInfo, россыпь — по ScatterProps (деревья Terrain). Обновляется по GroundMagic.PropVersion.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    public class PropViews : MonoBehaviour
    {
        // Выгрузка округляет места до сантиметров — с запасом.
        const float Near = 0.3f;

        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("Выше этого знак состояния не растёт, м (у домов и башен)")] public float maxMark = 3f;

        /// <summary>Один изменённый объект: свой вид в сцене и то, что показано вместо него.</summary>
        sealed class View
        {
            public Prop Prop;
            public GameObject Own;
            public int Tree = -1;
            public string Kind;
            public WorldStateDef State;
            public GameObject Shown;
            public bool Active;
        }

        readonly Dictionary<int, View> views = new Dictionary<int, View>();
        readonly Dictionary<string, List<PropInfo>> placed = new Dictionary<string, List<PropInfo>>();
        readonly List<ScatterHit> found = new List<ScatterHit>();
        readonly List<int> gone = new List<int>();
        ScatterProps scatter;
        MaterialPropertyBlock block;
        bool ready;
        int shown;

        void Awake()
        {
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            block = new MaterialPropertyBlock();
        }

        void Update()
        {
            GameCore core = game != null ? game.Core : null;
            if (core == null || game.valley == null || game.Data == null) return;
            if (!ready) Prepare();
            if (core.Ground.PropVersion == shown) return;
            shown = core.Ground.PropVersion;

            foreach (View v in views.Values) v.Active = false;
            foreach (int i in core.Ground.ActiveProps)
            {
                View v;
                if (!views.TryGetValue(i, out v)) views[i] = v = Find(core.Ground.Props[i]);
                v.Active = true;
                Show(v, core.Ground);
            }
            gone.Clear();
            foreach (KeyValuePair<int, View> kv in views) if (!kv.Value.Active) gone.Add(kv.Key);
            foreach (int i in gone)
            {
                View v = views[i];
                if (v.Shown != null) Destroy(v.Shown);
                SetOwn(v, true);
                views.Remove(i);
            }
        }

        void Prepare()
        {
            ready = true;
            foreach (PropInfo p in game.valley.GetComponentsInChildren<PropInfo>())
            {
                List<PropInfo> list;
                if (!placed.TryGetValue(p.kind, out list)) placed[p.kind] = list = new List<PropInfo>();
                list.Add(p);
            }
            scatter = game.valley.GetComponentInChildren<ScatterProps>();
            if (scatter != null) scatter.UseCopy(); // сейчас, а не посреди боя
        }

        /// <summary>Объект ядра → его вид в сцене: объект с PropInfo или дерево Terrain.</summary>
        View Find(Prop p)
        {
            var v = new View { Prop = p, Kind = p.Kind };
            Vector3 at = Place(p);
            List<PropInfo> list;
            if (placed.TryGetValue(p.Kind, out list))
            {
                foreach (PropInfo i in list)
                {
                    Vector3 d = i.transform.position - at;
                    if (d.x * d.x + d.z * d.z > Near * Near) continue;
                    v.Own = i.gameObject;
                    return v;
                }
            }
            if (scatter == null) return v;
            scatter.FindAll(at, Near, found);
            foreach (ScatterHit h in found) if (h.kind != null && h.kind.kind == p.Kind) v.Tree = h.index;
            return v;
        }

        void Show(View v, GroundMagic ground)
        {
            PropKind kind = ground.KindOf(v.Prop, null);
            WorldStateDef state = ground.PropState(v.Prop);
            string id = kind != null ? kind.Id : null;
            if (v.State == state && v.Kind == id) return;
            v.State = state;
            v.Kind = id;
            if (v.Shown != null) Destroy(v.Shown);
            v.Shown = null;
            bool same = id == v.Prop.Kind;
            SetOwn(v, same);
            if (kind == null) return;
            v.Shown = same ? Mark(v.Prop, kind, state) : Model(v, kind) ?? Figure(v.Prop, kind);
        }

        void SetOwn(View v, bool visible)
        {
            if (v.Own != null) v.Own.SetActive(visible);
            else if (v.Tree >= 0) scatter.SetVisible(v.Tree, visible);
        }

        Vector3 Place(Prop p) => game.Data.ToWorld((float)p.X, (float)p.Z, (float)p.Y);

        GameObject Root(Prop p, string name)
        {
            var g = new GameObject(name);
            g.transform.SetParent(transform, false);
            // Rot — радианы против часовой сверху, в Unity плюс по Y — по часовой.
            g.transform.SetPositionAndRotation(Place(p), Quaternion.Euler(0f, -(float)p.Rot * Mathf.Rad2Deg, 0f));
            return g;
        }

        /// <summary>
        /// Новый вид объекта — его моделью (PropInfo.becomes, кладёт импорт) или null: тогда фигуры.
        /// Коллайдеры выключены, как у фигур: пройти ли здесь, решает ядро.
        /// </summary>
        GameObject Model(View v, PropKind kind)
        {
            PropInfo info = v.Own != null ? v.Own.GetComponent<PropInfo>() : null;
            if (info == null || info.becomes == null) return null;
            foreach (PropSwap s in info.becomes)
            {
                if (s == null || s.kind != kind.Id || s.prefab == null) continue;
                GameObject g = Root(v.Prop, "Prop " + kind.Id);
                g.transform.localScale = Vector3.one * (float)v.Prop.Scale;
                GameObject m = Instantiate(s.prefab, g.transform, false);
                foreach (Collider c in m.GetComponentsInChildren<Collider>()) c.enabled = false;
                return g;
            }
            return null;
        }

        /// <summary>Новый вид объекта — фигурами из props.json.</summary>
        GameObject Figure(Prop p, PropKind kind)
        {
            GameObject g = Root(p, "Prop " + kind.Id);
            g.transform.localScale = Vector3.one * (float)p.Scale;
            foreach (PropPart part in kind.Parts) Shapes.Paint(Shapes.Part(part, g.transform), block, Shapes.Parse(part.Color));
            return g;
        }

        /// <summary>Знак состояния на объекте, который остался собой: пламя или круг у основания.</summary>
        GameObject Mark(Prop p, PropKind kind, WorldStateDef state)
        {
            if (state == null) return null;
            GameObject g = Root(p, "State " + state.Id);
            float height = Mathf.Clamp((float)(kind.Height * p.Scale), 0.6f, maxMark);
            float wide = Mathf.Clamp((float)(kind.Radius * p.Scale) * 2f, 0.6f, maxMark);
            GameObject m = Shapes.Make(state.Glow ? "cone" : "sphere", state.Id, Shapes.Glow);
            m.transform.SetParent(g.transform, false);
            m.transform.localPosition = Vector3.up * (state.Glow ? height / 2f : 0.1f);
            m.transform.localScale = state.Glow ? new Vector3(wide, height, wide) : new Vector3(wide * 1.5f, 0.2f, wide * 1.5f);
            Renderer r = m.GetComponent<Renderer>();
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            Shapes.Paint(r, block, Shapes.Parse(state.Color));
            return g;
        }
    }
}
