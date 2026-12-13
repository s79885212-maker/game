// Камера от 3-го лица, как в песочнице: висит за героем, правая кнопка мыши — осмотреться,
// колесо — ближе/дальше. Не проваливается в склон и стволы: если между героем и камерой что-то есть,
// камера подъезжает ближе.
// Мир — 2048×2048 м: дальняя плоскость отсечения тянется за конец дымки (look.json → sky.fog.far), иначе
// горы и дальний берег обрезаются раньше, чем растворяются в тумане.
using UnityEngine;

namespace OpenFW
{
    public class HeroCamera : MonoBehaviour
    {
        public Transform target;
        [Tooltip("Точка взгляда над ногами героя, м")] public float lookHeight = 1.6f;
        [Tooltip("Дистанция, м")] public float distance = 6f;
        public float minDistance = 1.5f;
        public float maxDistance = 14f;
        [Tooltip("На сколько метров приближает один щелчок колеса")] public float zoomStep = 1f;
        [Tooltip("Градусов поворота на пиксель мыши")] public float sensitivity = 0.2f;
        [Tooltip("Наклон камеры вниз, градусов")] public float pitch = 15f;
        public float minPitch = -30f;
        public float maxPitch = 75f;
        [Tooltip("Насколько дальняя плоскость отсечения дальше конца дымки, м")] public float farBeyondFog = 200f;

        float yaw;
        bool looking;

        void Start()
        {
            if (target != null) yaw = target.eulerAngles.y;
            FitFarClip();
        }

        /// <summary>
        /// Дальняя плоскость — за концом линейной дымки; без дымки — не ближе стороны долины.
        /// Только отодвигает: если в камере уже дальше, не трогает.
        /// </summary>
        public void FitFarClip()
        {
            Camera cam = GetComponent<Camera>();
            if (cam == null) return;
            float far = 0f;
            if (RenderSettings.fog && RenderSettings.fogMode == FogMode.Linear) far = RenderSettings.fogEndDistance + farBeyondFog;
            else
            {
                ValleyRoot valley = FindAnyObjectByType<ValleyRoot>();
                if (valley != null && valley.data != null) far = valley.data.size;
            }
            if (cam.farClipPlane < far) cam.farClipPlane = far;
        }

        void LateUpdate()
        {
            if (target == null) return;

            bool look = HeroInput.Looking();
            if (look != looking)
            {
                looking = look;
                Cursor.lockState = look ? CursorLockMode.Locked : CursorLockMode.None;
            }
            if (look)
            {
                Vector2 d = HeroInput.LookDelta();
                yaw += d.x * sensitivity;
                pitch = Mathf.Clamp(pitch - d.y * sensitivity, minPitch, maxPitch);
            }
            float zoom = HeroInput.Zoom();
            if (zoom != 0f) distance = Mathf.Clamp(distance - Mathf.Sign(zoom) * zoomStep, minDistance, maxDistance);

            Place();
        }

        /// <summary>Поставить камеру за героем сразу (и в редакторе — после «Добавить героя»).</summary>
        public void Place()
        {
            Vector3 pivot = target.position + Vector3.up * lookHeight;
            Quaternion rot = Quaternion.Euler(pitch, yaw, 0f);
            Vector3 back = rot * Vector3.back;
            float d = distance;
            RaycastHit hit;
            if (Physics.SphereCast(pivot, 0.25f, back, out hit, distance, Physics.DefaultRaycastLayers, QueryTriggerInteraction.Ignore) &&
                !hit.transform.IsChildOf(target))
            {
                d = Mathf.Max(0.3f, hit.distance);
            }
            transform.SetPositionAndRotation(pivot + back * d, rot);
        }
    }
}
