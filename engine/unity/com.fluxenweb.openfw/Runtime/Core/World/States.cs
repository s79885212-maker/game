// Временные состояния в бою (перенос src/world/status.ts): что значит «опутан», «оглушён», «горит».
// Смысл и длительность каждого — data/combat.json → states; здесь только правило, как они складываются.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Смысл состояния. Чего нет (null, false, 0) — не меняется.</summary>
    public sealed class StateDef
    {
        /// <summary>Длительность, с.</summary>
        public double Seconds;
        /// <summary>Множитель скорости (0 — стоит на месте).</summary>
        public double? Move;
        /// <summary>Не может атаковать и колдовать (act: false в данных).</summary>
        public bool NoAct;
        /// <summary>Урон в секунду.</summary>
        public double Dps;
        /// <summary>Множитель дальности, на которой видит сам, и на которой видят его.</summary>
        public double? Sight, Hidden;
        /// <summary>Множитель входящего урона (щит).</summary>
        public double? Damage;
        /// <summary>Подчинён: дерётся за героя.</summary>
        public bool Turned;
        /// <summary>Время стоит: другие состояния ждут.</summary>
        public bool Paused;
        /// <summary>Множитель урона и состояний от чужих заклинаний (антимагия — 0).</summary>
        public double? Spells;

        public static StateDef FromJson(Json j) => new StateDef
        {
            Seconds = JsonGet.Num(j["seconds"]),
            Move = JsonGet.OptNum(j["move"]),
            NoAct = j["act"].IsBool && !j["act"].AsBool,
            Dps = JsonGet.OptNum(j["dps"]) ?? 0,
            Sight = JsonGet.OptNum(j["sight"]),
            Hidden = JsonGet.OptNum(j["hidden"]),
            Damage = JsonGet.OptNum(j["damage"]),
            Turned = j["turned"].AsBool,
            Paused = j["paused"].AsBool,
            Spells = JsonGet.OptNum(j["spells"]),
        };

        /// <summary>Все состояния из combat.json → states (ключи с «_» — заметки).</summary>
        public static Dictionary<string, StateDef> AllFromJson(Json states)
        {
            var all = new Dictionary<string, StateDef>();
            foreach (var kv in states.Entries) if (!kv.Key.StartsWith("_")) all[kv.Key] = FromJson(kv.Value);
            return all;
        }
    }

    /// <summary>Что сейчас действует на существо: всё сложено из активных состояний.</summary>
    public sealed class Status
    {
        public double Move = 1;
        public bool Act = true;
        public double Dps;
        public double Sight = 1, Hidden = 1, Damage = 1;
        public bool Turned, Paused;
        public double Spells = 1;

        /// <summary>Пересчитать по активным состояниям (без выделения памяти — зовётся каждый кадр).</summary>
        public void Update(States states, double now, Dictionary<string, StateDef> defs)
        {
            Move = Sight = Hidden = Damage = Spells = 1;
            Act = true;
            Dps = 0;
            Turned = Paused = false;
            for (int i = 0; i < states.Count; i++)
            {
                if (states.UntilAt(i) <= now || !defs.TryGetValue(states.TagAt(i), out var d)) continue;
                if (d.Move.HasValue) Move *= d.Move.Value;
                if (d.NoAct) Act = false;
                Dps += d.Dps;
                if (d.Sight.HasValue) Sight *= d.Sight.Value;
                if (d.Hidden.HasValue) Hidden *= d.Hidden.Value;
                if (d.Damage.HasValue) Damage *= d.Damage.Value;
                if (d.Turned) Turned = true;
                if (d.Paused) Paused = true;
                if (d.Spells.HasValue) Spells *= d.Spells.Value;
            }
        }
    }

    /// <summary>Состояния существа: метка → до какого времени. Порядок — в каком появились (как Map в TS).</summary>
    public sealed class States
    {
        private readonly List<string> _tags = new List<string>();
        private readonly List<double> _until = new List<double>();

        public int Count => _tags.Count;
        /// <summary>Все метки, в том числе истёкшие (их убирает Prune).</summary>
        public IReadOnlyList<string> Tags => _tags;
        public string TagAt(int i) => _tags[i];
        public double UntilAt(int i) => _until[i];
        public void SetUntil(int i, double until) => _until[i] = until;

        /// <summary>Состояние с длительностью из данных (или своей); повторное — продлевает, но не укорачивает.</summary>
        public void Add(string tag, double now, Dictionary<string, StateDef> defs, double? seconds = null)
        {
            double until = now + (seconds ?? (defs.TryGetValue(tag, out var d) ? d.Seconds : 0));
            int i = _tags.IndexOf(tag);
            if (i < 0)
            {
                _tags.Add(tag);
                _until.Add(until);
            }
            else if (until > _until[i]) _until[i] = until;
        }

        public bool Remove(string tag)
        {
            int i = _tags.IndexOf(tag);
            if (i < 0) return false;
            RemoveAt(i);
            return true;
        }

        private void RemoveAt(int i)
        {
            _tags.RemoveAt(i);
            _until.RemoveAt(i);
        }

        /// <summary>Убрать истёкшие.</summary>
        public void Prune(double now)
        {
            for (int i = _tags.Count - 1; i >= 0; i--) if (_until[i] <= now) RemoveAt(i);
        }

        /// <summary>Активные метки (истёкшие здесь не удаляются).</summary>
        public List<string> Active(double now)
        {
            var out_ = new List<string>();
            for (int i = 0; i < _tags.Count; i++) if (_until[i] > now) out_.Add(_tags[i]);
            return out_;
        }

        public void Clear()
        {
            _tags.Clear();
            _until.Clear();
        }
    }
}
