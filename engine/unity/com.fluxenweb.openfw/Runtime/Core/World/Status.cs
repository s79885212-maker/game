// Временные состояния (горит, опутан, оглушён…) — перенос src/world/status.ts бит в бит.
// Смысл и длительность каждого — data/combat.json → states. Порядок меток — порядок добавления (как Map в JS):
// от него зависит порядок сложения урона, а значит и последний бит здоровья.

using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Смысл состояния. Чего нет (null) — не меняется.</summary>
    public sealed class StateDef
    {
        public double Seconds;
        public double? Move, Dps, Sight, Hidden, Damage, Spells;
        public bool? Act, Turned, Paused;

        public static Dictionary<string, StateDef> AllFromJson(Json states)
        {
            var d = new Dictionary<string, StateDef>();
            foreach (var kv in states.Entries)
            {
                if (kv.Key.StartsWith("_")) continue;
                var s = kv.Value;
                d[kv.Key] = new StateDef
                {
                    Seconds = JsonGet.OptNum(s["seconds"]) ?? 0,
                    Move = JsonGet.OptNum(s["move"]),
                    Dps = JsonGet.OptNum(s["dps"]),
                    Sight = JsonGet.OptNum(s["sight"]),
                    Hidden = JsonGet.OptNum(s["hidden"]),
                    Damage = JsonGet.OptNum(s["damage"]),
                    Spells = JsonGet.OptNum(s["spells"]),
                    Act = JsonGet.OptBool(s["act"]),
                    Turned = JsonGet.OptBool(s["turned"]),
                    Paused = JsonGet.OptBool(s["paused"]),
                };
            }
            return d;
        }
    }

    /// <summary>Метка → время окончания, в порядке добавления.</summary>
    public sealed class States
    {
        private readonly List<string> _order = new List<string>();
        private readonly Dictionary<string, double> _until = new Dictionary<string, double>();

        public int Count => _order.Count;
        public IReadOnlyList<string> Tags => _order;
        public double Until(string tag) => _until[tag];
        public bool TryGet(string tag, out double until) => _until.TryGetValue(tag, out until);

        public void Set(string tag, double until)
        {
            if (!_until.ContainsKey(tag)) _order.Add(tag);
            _until[tag] = until;
        }

        public void Delete(string tag)
        {
            if (_until.Remove(tag)) _order.Remove(tag);
        }

        public void Clear()
        {
            _order.Clear();
            _until.Clear();
        }
    }

    /// <summary>Что сейчас действует на существо: всё сложено из активных состояний.</summary>
    public sealed class Status
    {
        public double Move = 1, Dps, Sight = 1, Hidden = 1, Damage = 1, Spells = 1;
        public bool Act = true, Turned, Paused;
    }

    public static class StatusRules
    {
        /// <summary>Состояние с длительностью из данных; повторное — продлевает, но не укорачивает.</summary>
        public static void Add(States states, string tag, double now, Dictionary<string, StateDef> defs, double? seconds = null)
        {
            double until = now + (seconds ?? (defs.TryGetValue(tag, out var d) ? d.Seconds : 0));
            double was = states.TryGet(tag, out var u) ? u : double.NegativeInfinity;
            if (until > was) states.Set(tag, until);
        }

        /// <summary>Убрать истёкшие состояния.</summary>
        public static void Prune(States states, double now)
        {
            for (int i = states.Count - 1; i >= 0; i--)
            {
                var tag = states.Tags[i];
                if (states.Until(tag) <= now) states.Delete(tag);
            }
        }

        public static Status Of(States states, double now, Dictionary<string, StateDef> defs, Status s = null)
        {
            s ??= new Status();
            s.Move = 1;
            s.Act = true;
            s.Dps = 0;
            s.Sight = 1;
            s.Hidden = 1;
            s.Damage = 1;
            s.Turned = false;
            s.Paused = false;
            s.Spells = 1;
            foreach (var tag in states.Tags)
            {
                if (states.Until(tag) <= now) continue;
                if (!defs.TryGetValue(tag, out var d)) continue;
                if (d.Move.HasValue) s.Move *= d.Move.Value;
                if (d.Act == false) s.Act = false;
                if (d.Dps.HasValue && d.Dps.Value != 0) s.Dps += d.Dps.Value;
                if (d.Sight.HasValue) s.Sight *= d.Sight.Value;
                if (d.Hidden.HasValue) s.Hidden *= d.Hidden.Value;
                if (d.Damage.HasValue) s.Damage *= d.Damage.Value;
                if (d.Turned == true) s.Turned = true;
                if (d.Paused == true) s.Paused = true;
                if (d.Spells.HasValue) s.Spells *= d.Spells.Value;
            }
            return s;
        }
    }
}
