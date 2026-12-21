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
        /// <summary>Игрок печатает в поле (гримуар): клавиши игры молчат, чтобы WASD не уводили героя, а Q/E не колдовали. Ставит GrimoireView.</summary>
        public static bool Typing;
        /// <summary>Указатель над окном гримуара: клик не бьёт мечом.</summary>
        public static bool OverUi;

        /// <summary>Куда идти: x — вправо, y — вперёд, длина ≤ 1.</summary>
        public static Vector2 Move()
        {
            if (Typing) return Vector2.zero;
            Vector2 v = new Vector2(Axis(Key('d') || Key('→'), Key('a') || Key('←')), Axis(Key('w') || Key('↑'), Key('s') || Key('↓')));
            return v.sqrMagnitude > 1f ? v.normalized : v;
        }

        /// <summary>Пробел нажат в этом кадре — прыжок.</summary>
        public static bool Jump()
        {
            if (Typing) return false;
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Keyboard.current != null && Keyboard.current.spaceKey.wasPressedThisFrame;
#else
            return Input.GetKeyDown(KeyCode.Space);
#endif
        }

        /// <summary>
        /// Клавиша нажата в этом кадре. code — как в данных и в браузере (KeyboardEvent.code): KeyQ, Digit1, Tab, Space.
        /// Неизвестный код — false (опечатка в data/*.json не ломает игру). Разбор кода — один раз, дальше из словаря.
        /// </summary>
        public static bool Pressed(string code)
        {
            if (string.IsNullOrEmpty(code) || Typing) return false;
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            Keyboard kb = Keyboard.current;
            Key key = KeyOf(code);
            return kb != null && key != UnityEngine.InputSystem.Key.None && kb[key].wasPressedThisFrame;
#else
            KeyCode key = KeyOf(code);
            return key != KeyCode.None && Input.GetKeyDown(key);
#endif
        }

        /// <summary>Клавиша зажата сейчас (блок держится, пока нажата). Код — как в Pressed.</summary>
        public static bool Held(string code)
        {
            if (string.IsNullOrEmpty(code) || Typing) return false;
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            Keyboard kb = Keyboard.current;
            Key key = KeyOf(code);
            return kb != null && key != UnityEngine.InputSystem.Key.None && kb[key].isPressed;
#else
            KeyCode key = KeyOf(code);
            return key != KeyCode.None && Input.GetKey(key);
#endif
        }

#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
        static readonly System.Collections.Generic.Dictionary<string, UnityEngine.InputSystem.Key> keys = new System.Collections.Generic.Dictionary<string, UnityEngine.InputSystem.Key>();

        static UnityEngine.InputSystem.Key KeyOf(string code)
        {
            UnityEngine.InputSystem.Key key;
            if (keys.TryGetValue(code, out key)) return key;
            // KeyQ → Q; Digit1 и Tab — как есть (так зовутся и в Input System).
            string name = code.StartsWith("Key") ? code.Substring(3) : code;
            if (!System.Enum.TryParse(name, out key)) key = UnityEngine.InputSystem.Key.None;
            keys[code] = key;
            return key;
        }
#else
        static readonly System.Collections.Generic.Dictionary<string, KeyCode> keys = new System.Collections.Generic.Dictionary<string, KeyCode>();

        static KeyCode KeyOf(string code)
        {
            KeyCode key;
            if (keys.TryGetValue(code, out key)) return key;
            string name = code.StartsWith("Key") ? code.Substring(3) : code;
            if (name.StartsWith("Digit")) name = "Alpha" + name.Substring(5); // в старом вводе цифры — Alpha1…
            if (!System.Enum.TryParse(name, out key)) key = KeyCode.None;
            keys[code] = key;
            return key;
        }
#endif

        /// <summary>Где указатель, в координатах IMGUI (y сверху вниз).</summary>
        public static Vector2 MouseGui()
        {
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            Vector2 p = Mouse.current != null ? Mouse.current.position.ReadValue() : Vector2.zero;
#else
            Vector2 p = Input.mousePosition;
#endif
            return new Vector2(p.x, Screen.height - p.y);
        }

        /// <summary>Левая кнопка мыши нажата в этом кадре — удар оружием.</summary>
        public static bool Strike()
        {
            if (OverUi) return false;
#if OPENFW_INPUT_SYSTEM && ENABLE_INPUT_SYSTEM
            return Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame;
#else
            return Input.GetMouseButtonDown(0);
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
