// Подписи над целью: число урона или лечения, слово («мимо», «повержен»). Чистое ядро без движка: что и где показать,
// как складываются частые удары, как подпись поднимается и гаснет. Рисует Game/PopupView.cs. Числа и цвета — visual.json → popups.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Вид подписи: цвет, размер шрифта, высота над землёй в начале, знак перед числом.</summary>
    public sealed class PopupKind
    {
        public string Id;
        public string Color;
        public double Size;
        public double Height;
        public string Sign;
    }

    /// <summary>data/magic/visual.json → popups.</summary>
    public sealed class PopupRules
    {
        public double Life, Rise, FadeFrom, Merge;
        public int Max;
        public Dictionary<string, PopupKind> Kinds = new Dictionary<string, PopupKind>();
        /// <summary>Подпись по умолчанию у вида без числа: «мимо», «увернулся».</summary>
        public Dictionary<string, string> Words = new Dictionary<string, string>();

        public static PopupRules Create(Json p)
        {
            var c = new DataCheck();
            c.Need(p.IsObject, "visual.json → popups: нужны правила подписей");
            if (p.IsObject)
            {
                c.Need(DataCheck.Gt(p["life"], 0), "visual.json → popups.life: > 0");
                c.Need(DataCheck.Ge(p["rise"], 0), "visual.json → popups.rise: ≥ 0");
                c.Need(DataCheck.Ge(p["fadeFrom"], 0) && DataCheck.Lt(p["fadeFrom"], 1), "visual.json → popups.fadeFrom: от 0 до 1 (не включая 1)");
                c.Need(DataCheck.Ge(p["merge"], 0), "visual.json → popups.merge: ≥ 0");
                c.Need(DataCheck.Gt(p["max"], 0), "visual.json → popups.max: > 0");
                c.Need(p["kinds"].IsObject, "visual.json → popups.kinds: нужны виды подписей");
                foreach (var kv in p["kinds"].Entries)
                {
                    if (kv.Key.StartsWith("_", StringComparison.Ordinal)) continue;
                    Json k = kv.Value;
                    c.Need(k["color"].IsString && k["color"].AsString.StartsWith("#", StringComparison.Ordinal), $"visual.json → popups.kinds.{kv.Key}.color: цвет «#rrggbb»");
                    c.Need(DataCheck.Gt(k["size"], 0), $"visual.json → popups.kinds.{kv.Key}.size: > 0");
                    c.Need(DataCheck.Ge(k["height"], 0), $"visual.json → popups.kinds.{kv.Key}.height: ≥ 0");
                    c.Need(k["sign"].IsString, $"visual.json → popups.kinds.{kv.Key}.sign: строка (может быть пустой)");
                }
            }
            if (p["words"].IsObject)
            {
                foreach (var kv in p["words"].Entries) c.Need(kv.Value.IsString && p["kinds"][kv.Key].IsObject, $"visual.json → popups.words.{kv.Key}: строка, и вид «{kv.Key}» должен быть в kinds");
            }
            c.ThrowIfAny("data/magic/visual.json");
            var r = new PopupRules
            {
                Life = p["life"].AsNumber, Rise = p["rise"].AsNumber, FadeFrom = p["fadeFrom"].AsNumber,
                Merge = p["merge"].AsNumber, Max = (int)p["max"].AsNumber,
            };
            foreach (var kv in p["kinds"].Entries)
            {
                if (kv.Key.StartsWith("_", StringComparison.Ordinal)) continue;
                r.Kinds[kv.Key] = new PopupKind
                {
                    Id = kv.Key, Color = kv.Value["color"].AsString, Size = kv.Value["size"].AsNumber,
                    Height = kv.Value["height"].AsNumber, Sign = kv.Value["sign"].AsString,
                };
            }
            foreach (var kv in p["words"].Entries) r.Words[kv.Key] = kv.Value.AsString;
            return r;
        }
    }

    /// <summary>Одна подпись. X, Z — точка в схеме области; Height — метров над землёй в начале.</summary>
    public sealed class Popup
    {
        public PopupKind Kind;
        public string Text;
        public double X, Z, Height;
        public double Born;
        /// <summary>Чья подпись (id цели) — для слияния частых ударов; null — не сливается.</summary>
        public string Owner;
        /// <summary>Сколько набралось при слиянии (для чисел).</summary>
        public double Amount;
        public bool IsNumber;
    }

    /// <summary>Где подпись сейчас: на сколько поднялась и насколько видна (1 — полностью, 0 — погасла).</summary>
    public struct PopupFrame
    {
        public Popup Popup;
        public double Rise;
        public double Alpha;
    }

    public sealed class Popups
    {
        private readonly PopupRules _rules;
        private readonly List<Popup> _list = new List<Popup>();

        public Popups(PopupRules rules)
        {
            _rules = rules;
        }

        public IReadOnlyList<Popup> List => _list;

        /// <summary>Число: урон, лечение. Удары одного вида по одной цели в окне merge складываются в одну подпись.</summary>
        public void Amount(string kind, string owner, double amount, double x, double z, double now)
        {
            PopupKind k = Kind(kind);
            if (k == null || !(amount > 0)) return;
            if (owner != null)
            {
                for (int i = _list.Count - 1; i >= 0; i--)
                {
                    Popup q = _list[i];
                    if (q.IsNumber && q.Kind == k && q.Owner == owner && now - q.Born <= _rules.Merge)
                    {
                        q.Amount += amount;
                        q.Text = Format(k, q.Amount);
                        q.X = x;
                        q.Z = z;
                        return;
                    }
                }
            }
            Push(new Popup { Kind = k, Text = Format(k, amount), X = x, Z = z, Height = k.Height, Born = now, Owner = owner, Amount = amount, IsNumber = true });
        }

        /// <summary>Слово: «мимо», «повержен», название реакции. text = null — слово вида из words.</summary>
        public void Word(string kind, string text, double x, double z, double now)
        {
            PopupKind k = Kind(kind);
            if (text == null) _rules.Words.TryGetValue(kind, out text);
            if (k == null || string.IsNullOrEmpty(text)) return;
            Push(new Popup { Kind = k, Text = text, X = x, Z = z, Height = k.Height, Born = now });
        }

        /// <summary>Подписи, которые ещё видны; отжившие убираются.</summary>
        public void Frames(double now, List<PopupFrame> into)
        {
            into.Clear();
            _list.RemoveAll(p => now - p.Born >= _rules.Life);
            foreach (Popup p in _list)
            {
                double t = Math.Max(0, (now - p.Born) / _rules.Life);
                double a = t <= _rules.FadeFrom ? 1 : 1 - (t - _rules.FadeFrom) / (1 - _rules.FadeFrom);
                into.Add(new PopupFrame { Popup = p, Rise = _rules.Rise * t, Alpha = Math.Max(0, Math.Min(1, a)) });
            }
        }

        /// <summary>Число для подписи: одна цифра после запятой, без «.0» (как в журнале и песочнице).</summary>
        public static string Format(PopupKind k, double amount) => k.Sign + Js.NumberToString(Math.Round(amount * 10) / 10);

        private PopupKind Kind(string id) => _rules.Kinds.TryGetValue(id, out PopupKind k) ? k : null;

        private void Push(Popup p)
        {
            _list.Add(p);
            // Подписей слишком много — старейшие уходят первыми.
            while (_list.Count > _rules.Max) _list.RemoveAt(0);
        }
    }
}
