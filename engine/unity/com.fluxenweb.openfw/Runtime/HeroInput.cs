// Управление героем: WASD/стрелки — идти, пробел — прыжок, правая кнопка мыши — осмотреться, колесо — дистанция камеры
// (как в песочнице). Работает с обоими вводами Unity: новый Input System (по умолчанию в проектах Unity 6)
// и старый Input Manager — какой включён в Project Settings → Player → Active Input Handling.
using UnityEngine;
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace OpenFW
{
    public static class HeroInput
    {
        /// <summary>Куда идти: x — вправо, y — вперёд, длина ≤ 1.</summary>
        public static Vector2 Move()
        {
            Vector2 v = new Vector2(Axis(Key('d') || Key('→'), Key('a') || Key('←')), Axis(Key('w') || Key('↑'), Key('s') || Key('↓')));
            return v.sqrMagnitude > 1f ? v.normalized : v;
        }

        /// <summary>Пробел нажат в этом кадре — прыжок.</summary>
        public static bool Jump()
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Keyboard.current != null && Keyboard.current.spaceKey.wasPressedThisFrame;
#else
            return Input.GetKeyDown(KeyCode.Space);
#endif
        }

        static float Axis(bool plus, bool minus)
        {
            return (plus ? 1f : 0f) - (minus ? 1f : 0f);
        }

        /// <summary>Зажата правая кнопка мыши — камера поворачивается за мышью.</summary>
        public static bool Looking()
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Mouse.current != null && Mouse.current.rightButton.isPressed;
#else
            return Input.GetMouseButton(1);
#endif
        }

        /// <summary>Сдвиг мыши за кадр в пикселях.</summary>
        public static Vector2 LookDelta()
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Mouse.current != null ? Mouse.current.delta.ReadValue() : Vector2.zero;
#else
            // Старый ввод отдаёт сдвиг × 0,1 (чувствительность оси по умолчанию).
            return new Vector2(Input.GetAxisRaw("Mouse X"), Input.GetAxisRaw("Mouse Y")) * 10f;
#endif
        }

        /// <summary>Прокрутка колеса: больше нуля — от себя (приблизить), 0 — не крутили.</summary>
        public static float Zoom()
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Mouse.current != null ? Mouse.current.scroll.ReadValue().y : 0f;
#else
            return Input.mouseScrollDelta.y;
#endif
        }

        static bool Key(char k)
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            Keyboard kb = Keyboard.current;
            if (kb == null) return false;
            switch (k)
            {
                case 'w': return kb.wKey.isPressed;
                case 'a': return kb.aKey.isPressed;
                case 's': return kb.sKey.isPressed;
                case 'd': return kb.dKey.isPressed;
                case '↑': return kb.upArrowKey.isPressed;
                case '↓': return kb.downArrowKey.isPressed;
                case '←': return kb.leftArrowKey.isPressed;
                default: return kb.rightArrowKey.isPressed;
            }
#else
            switch (k)
            {
                case 'w': return Input.GetKey(KeyCode.W);
                case 'a': return Input.GetKey(KeyCode.A);
                case 's': return Input.GetKey(KeyCode.S);
                case 'd': return Input.GetKey(KeyCode.D);
                case '↑': return Input.GetKey(KeyCode.UpArrow);
                case '↓': return Input.GetKey(KeyCode.DownArrow);
                case '←': return Input.GetKey(KeyCode.LeftArrow);
                default: return Input.GetKey(KeyCode.RightArrow);
            }
#endif
        }
    }
}
