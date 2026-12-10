// Герой для прогулки по долине — те же правила шага, что в песочнице и в npm run walk (src/world/walk.ts):
//   вверх — не круче walkSlope (CharacterController.slopeLimit), вниз — всегда;
//   вброд — не глубже wadeDepth (из воды наружу — всегда, чтобы не застрять);
//   сквозь стволы и стены — нельзя (коллайдеры объектов из импорта);
//   пробел — прыжок на уступ до jumpHeight (решено 10 дек 2026); падение — с ускорением gravity;
//   у метки climbTag (поверхность или объект ближе climbReach) — лезть вверх по любой крутизне со скоростью climbSpeed.
// Числа берутся из ValleyData, то есть из data/*.json. Ставится меню OpenFW → Добавить героя на старт.
// Магии мира (лоза, груда камней, открытая дверь) в Unity пока нет — лезть можно только у меток из выгрузки.
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW
{
    [RequireComponent(typeof(CharacterController))]
    public class HeroController : MonoBehaviour
    {
        [Tooltip("Долина; пусто — найдётся в сцене")] public ValleyRoot valley;
        [Tooltip("Относительно чего WASD; пусто — главная камера")] public Transform view;
        [Tooltip("Как быстро герой поворачивается лицом по ходу, градусов в секунду")] public float turnSpeed = 720f;

        /// <summary>Поверхность под ногами (null — долины нет).</summary>
        public SurfaceInfo Surface { get; private set; }
        /// <summary>Глубина воды под ногами, м.</summary>
        public float Depth { get; private set; }
        /// <summary>Герой лезет вверх (у метки лазания и упёрся в склон или стену).</summary>
        public bool Climbing { get; private set; }

        CharacterController body;
        ValleyData data;
        Terrain ground;
        float fall; // вертикальная скорость, м/с
        CollisionFlags lastHit;
        /// <summary>Объекты с меткой лазания — их мало, ищем один раз.</summary>
        readonly List<PropInfo> climbProps = new List<PropInfo>();

        void Awake()
        {
            body = GetComponent<CharacterController>();
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            data = valley != null ? valley.data : null;
            ground = valley != null ? valley.GetComponentInChildren<Terrain>() : Terrain.activeTerrain;
            if (data != null)
            {
                body.slopeLimit = data.walkSlope;
                body.radius = data.heroRadius;
                if (!string.IsNullOrEmpty(data.climbTag))
                {
                    foreach (PropInfo p in valley.GetComponentsInChildren<PropInfo>())
                    {
                        if (p.HasTag(data.climbTag)) climbProps.Add(p);
                    }
                }
            }
        }

        void Update()
        {
            Vector2 input = HeroInput.Move();
            Transform eye = view != null ? view : (Camera.main != null ? Camera.main.transform : transform);
            Vector3 forward = Flat(eye.forward);
            Vector3 right = Flat(eye.right);
            Vector3 move = forward * input.y + right * input.x;
            if (move.sqrMagnitude > 1f) move.Normalize();

            float speed = data != null ? data.walkSpeed : 5f;
            Vector3 step = move * speed * Time.deltaTime;
            if (step.sqrMagnitude > 0f && TooDeep(transform.position + step)) step = Vector3.zero;
            if (move.sqrMagnitude > 0.01f)
            {
                transform.rotation = Quaternion.RotateTowards(transform.rotation, Quaternion.LookRotation(move), turnSpeed * Time.deltaTime);
            }

            // Лазание: у метки лазания и упёрся в стену или склон круче slopeLimit — лезем вверх.
            bool canClimb = data != null && CanClimbHere();
            Climbing = canClimb && move.sqrMagnitude > 0.01f && (lastHit & CollisionFlags.Sides) != 0;
            if (data != null) body.slopeLimit = canClimb ? 90f : data.walkSlope;

            float gravity = data != null && data.gravity > 0f ? data.gravity : -Physics.gravity.y;
            if (Climbing) fall = data.climbSpeed;
            else
            {
                if (body.isGrounded && fall < 0f) fall = -2f; // прижать к земле, чтобы isGrounded не мигал на склоне
                if (body.isGrounded && data != null && data.jumpHeight > 0f && HeroInput.Jump())
                {
                    fall = Mathf.Sqrt(2f * gravity * data.jumpHeight); // ровно на jumpHeight вверх
                }
                fall -= gravity * Time.deltaTime;
            }
            lastHit = body.Move(step + Vector3.up * fall * Time.deltaTime);

            if (data != null)
            {
                Surface = data.SurfaceAt(transform.position);
                Depth = data.DepthAt(transform.position);
            }
        }

        static Vector3 Flat(Vector3 v)
        {
            v.y = 0f;
            return v.sqrMagnitude > 1e-6f ? v.normalized : Vector3.zero;
        }

        /// <summary>Шаг в воду глубже wadeDepth запрещён — кроме шага, после которого мельче, чем сейчас.</summary>
        bool TooDeep(Vector3 next)
        {
            if (data == null || ground == null) return false;
            next.y = ground.SampleHeight(next) + ground.transform.position.y;
            float deep = data.DepthAt(next);
            return deep > data.wadeDepth && deep > data.DepthAt(transform.position);
        }

        /// <summary>Метка лазания у поверхности под ногами или у объекта рядом (как climbable в walk.ts).</summary>
        bool CanClimbHere()
        {
            Vector3 at = transform.position;
            if (data.ClimbableSurface(at)) return true;
            for (int i = 0; i < climbProps.Count; i++)
            {
                PropInfo p = climbProps[i];
                if (p == null) continue;
                float reach = p.radius * p.transform.localScale.x + (p.climb > 0f ? p.climb : data.climbReach);
                Vector3 d = p.transform.position - at;
                d.y = 0f;
                if (d.sqrMagnitude <= reach * reach) return true;
            }
            return false;
        }
    }
}
