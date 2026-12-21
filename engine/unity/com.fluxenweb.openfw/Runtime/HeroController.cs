// Герой для прогулки по долине — те же правила шага, что в песочнице и в npm run walk (src/world/walk.ts):
//   вверх — не круче walkSlope (CharacterController.slopeLimit), вниз — всегда;
//   вброд — не глубже wadeDepth (из воды наружу — всегда, чтобы не застрять);
//   сквозь стволы и стены — нельзя (коллайдеры объектов из импорта);
//   пробел — прыжок на уступ до jumpHeight (решено 10 дек 2026); падение — с ускорением gravity;
//   у метки climbTag (поверхность или объект ближе climbReach) — лезть вверх по любой крутизне со скоростью climbSpeed.
// Числа берутся из ValleyData, то есть из data/*.json. Ставится меню OpenFW → Добавить героя на старт.
// Когда в сцене есть игра (GameWorld) и ядро готово, шаг по земле решает Walker ядра — то же правило, что в
// песочнице: край, стволы, брод, крутизна, прыжок, лазание и магия мира (лёд, корни). Скорость и оглушение —
// из состояний героя в бою (Status.Move, Status.Act). Пока ядро грузится — ходьба по правилам выгрузки, как раньше.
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
        [Tooltip("Игра на ядре; пусто — найдётся в сцене (может не быть — тогда просто прогулка)")] public Game.GameWorld game;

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
        bool held;  // стоит на льду, корнях или камнях над водой — коллайдера у них нет, высоту знает ядро
        CollisionFlags lastHit;
        /// <summary>Объекты с меткой лазания — их мало, ищем один раз.</summary>
        readonly List<PropInfo> climbProps = new List<PropInfo>();

        void Awake()
        {
            body = GetComponent<CharacterController>();
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            data = valley != null ? valley.data : null;
            ground = valley != null ? valley.GetComponentInChildren<Terrain>() : Terrain.activeTerrain;
            if (game == null) game = FindAnyObjectByType<Game.GameWorld>();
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

        // Рывок (warrior.json → dodge): distance м за time с, шаг каждый кадр по кривой «быстро, потом тише» (как в песочнице).
        Vector3 dashDir;
        float dashDistance, dashTime, dashLeft, dashDone;

        /// <summary>Идёт рывок: ходьба по клавишам на это время не работает.</summary>
        public bool Dashing => dashLeft > 0f;

        /// <summary>Рывок в сторону dir на distance м за time с (шаги — по правилам ядра, сквозь стены не пройдёт).</summary>
        public void Dash(Vector3 dir, float distance, float time)
        {
            dir = Flat(dir);
            if (dir == Vector3.zero || time <= 0f) return;
            dashDir = dir;
            dashDistance = distance;
            dashTime = dashLeft = time;
            dashDone = 0f;
        }

        /// <summary>Куда герой пойдёт по клавишам прямо сейчас (в мире, по взгляду камеры); нулевой — клавиши не нажаты.</summary>
        public Vector3 InputDirection()
        {
            Vector2 input = HeroInput.Move();
            Transform eye = view != null ? view : (Camera.main != null ? Camera.main.transform : transform);
            Vector3 move = Flat(eye.forward) * input.y + Flat(eye.right) * input.x;
            return move.sqrMagnitude > 1f ? move.normalized : move;
        }

        /// <summary>Шаг рывка за кадр: кривая 1 − (1 − k)³, как ease() в web/scene.js.</summary>
        Vector3 DashStep(float dt)
        {
            dashLeft = Mathf.Max(0f, dashLeft - dt);
            float k = 1f - dashLeft / dashTime;
            float want = dashDistance * (1f - (1f - k) * (1f - k) * (1f - k));
            float delta = want - dashDone;
            dashDone = want;
            return dashDir * delta;
        }

        void Update()
        {
            Vector3 move = InputDirection();

            float speed = data != null ? data.walkSpeed : 5f;
            Game.GameCore core = game != null ? game.Core : null;
            if (core != null)
            {
                // Убит или оглушён — стоит; замедлен или ускорен — Status.Move; броня, блок и ярость — Defense.MoveMul.
                OpenFW.World.Hero h = core.Combat.Hero;
                if (!h.Alive || !h.Status.Act || h.Status.Paused) move = Vector3.zero;
                speed *= (float)h.Status.Move * (float)core.Defense.MoveMul();
            }
            if (Dashing) move = Vector3.zero;
            Vector3 step = move * speed * Time.deltaTime;
            if (Dashing) step += DashStep(Time.deltaTime);
            if (step.sqrMagnitude > 0f)
            {
                if (core != null) step = CoreStep(core, step);
                else if (TooDeep(transform.position + step)) step = Vector3.zero;
            }
            if (move.sqrMagnitude > 0.01f)
            {
                transform.rotation = Quaternion.RotateTowards(transform.rotation, Quaternion.LookRotation(move), turnSpeed * Time.deltaTime);
            }

            // Лазание: у метки лазания и упёрся в стену или склон круче slopeLimit — лезем вверх.
            bool canClimb = data != null && (core != null ? CoreClimb(core, move) : CanClimbHere());
            Climbing = canClimb && move.sqrMagnitude > 0.01f && (lastHit & CollisionFlags.Sides) != 0;
            if (data != null) body.slopeLimit = canClimb ? 90f : data.walkSlope;

            float gravity = data != null && data.gravity > 0f ? data.gravity : -Physics.gravity.y;
            if (Climbing) fall = data.climbSpeed;
            else
            {
                if (Grounded && fall < 0f) fall = -2f; // прижать к земле, чтобы isGrounded не мигал на склоне
                if (Grounded && data != null && data.jumpHeight > 0f && HeroInput.Jump())
                {
                    fall = Mathf.Sqrt(2f * gravity * data.jumpHeight); // ровно на jumpHeight вверх
                }
                fall -= gravity * Time.deltaTime;
            }
            lastHit = body.Move(step + Vector3.up * fall * Time.deltaTime);
            if (core != null) StandOnMagic(core);

            if (data != null)
            {
                Surface = data.SurfaceAt(transform.position);
                Depth = data.DepthAt(transform.position);
            }
        }

        /// <summary>На земле — или на том, что магия держит над водой.</summary>
        bool Grounded => body.isGrounded || held;

        /// <summary>
        /// Лёд, корни и камни держат над водой (Walker.Ground): провалился ниже — поднять на поверхность.
        /// Растаяло — held снимается, и герой опускается на дно сам.
        /// </summary>
        void StandOnMagic(Game.GameCore core)
        {
            held = false;
            Vector3 at = transform.position;
            Vector2 a = data.ToArea(at);
            if (fall > 0f || !core.Ground.HoldsAt(a.x, a.y)) return;
            float floor = (float)core.Walker.Ground(a.x, a.y);
            if (at.y > floor + 0.05f) return; // ещё падает или стоит на берегу выше льда
            held = true;
            if (at.y < floor) body.Move(Vector3.up * (floor - at.y));
        }

        /// <summary>Лазание по правилу ядра: метка у поверхности, у объекта или от магии (лоза, груда камней) — здесь или на шаг вперёд.</summary>
        bool CoreClimb(Game.GameCore core, Vector3 move)
        {
            Vector2 a = data.ToArea(transform.position), b = data.ToArea(transform.position + move * (body.radius + 0.5f));
            return core.Walker.Climbable(a.x, a.y) || core.Walker.Climbable(b.x, b.y);
        }

        /// <summary>
        /// Шаг по правилу ядра (Walker.CanStep): нельзя целиком — пробуем вдоль одной оси, чтобы герой
        /// скользил вдоль ствола или берега, а не застревал.
        /// </summary>
        Vector3 CoreStep(Game.GameCore core, Vector3 step)
        {
            Vector3 at = transform.position;
            bool air = !Grounded;
            if (CanStep(core, at, at + step, air)) return step;
            Vector3 x = new Vector3(step.x, 0f, 0f), z = new Vector3(0f, 0f, step.z);
            if (Mathf.Abs(step.x) >= Mathf.Abs(step.z))
            {
                if (CanStep(core, at, at + x, air)) return x;
                if (CanStep(core, at, at + z, air)) return z;
            }
            else
            {
                if (CanStep(core, at, at + z, air)) return z;
                if (CanStep(core, at, at + x, air)) return x;
            }
            return Vector3.zero;
        }

        bool CanStep(Game.GameCore core, Vector3 from, Vector3 to, bool airborne)
        {
            Vector2 a = data.ToArea(from), b = data.ToArea(to);
            return core.Walker.CanStep(a.x, a.y, b.x, b.y, true, airborne);
        }

        /// <summary>Перенести героя (возрождение, телепорт): CharacterController иначе не пустит сквозь стены.</summary>
        public void Teleport(Vector3 to)
        {
            body.enabled = false;
            transform.position = to;
            body.enabled = true;
            fall = 0f;
            held = false;
        }

        /// <summary>Повернуться лицом по направлению (каст и удар — туда, куда смотрит камера).</summary>
        public void Face(Vector3 dir)
        {
            dir = Flat(dir);
            if (dir != Vector3.zero) transform.rotation = Quaternion.LookRotation(dir);
        }

        /// <summary>Куда смотрит камера героя — туда и целится.</summary>
        public Vector3 LookDir
        {
            get
            {
                Transform eye = view != null ? view : (Camera.main != null ? Camera.main.transform : transform);
                return eye.forward;
            }
        }

        /// <summary>Толкнуть героя (удар врага с толчком): по шагам ядра, чтобы не улететь в стену.</summary>
        public void Push(Vector3 delta)
        {
            Game.GameCore core = game != null ? game.Core : null;
            if (core != null) delta = CoreStep(core, delta);
            body.Move(delta);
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
