// Куда упадёт заклинание «Вперёд»: кружок на земле, воде или у объекта, в который упрётся полёт. Камера висит за
// героем, и прицел в центре экрана закрывала бы его спина — поэтому метка лежит в мире. Целится HeroMagic.Aim.
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(210)]
    [RequireComponent(typeof(HeroMagic))]
    public class AimMarker : MonoBehaviour
    {
        [Tooltip("Размер метки, м")] public float size = 0.7f;
        public Color color = new Color(1f, 0.95f, 0.75f);

        HeroMagic magic;
        Transform mark;

        void Awake()
        {
            magic = GetComponent<HeroMagic>();
        }

        void LateUpdate()
        {
            ShotEnd end;
            bool visible = magic.Aim(out end) && end.Hit;
            if (mark == null)
            {
                if (!visible) return;
                GameObject g = Shapes.Make("sphere", "Aim", Shapes.Glow);
                Renderer r = g.GetComponent<Renderer>();
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                Shapes.Paint(r, new MaterialPropertyBlock(), color);
                mark = g.transform;
                mark.localScale = new Vector3(size, 0.06f, size);
            }
            if (mark.gameObject.activeSelf != visible) mark.gameObject.SetActive(visible);
            if (visible) mark.position = magic.ToScene(end);
        }

        void OnDisable()
        {
            if (mark != null) mark.gameObject.SetActive(false);
        }
    }
}
