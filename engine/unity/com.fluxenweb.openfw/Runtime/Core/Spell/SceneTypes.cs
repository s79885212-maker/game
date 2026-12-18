// Что получает сцена от заклинания и правила вида (перенос типов src/spell/scene.ts; data/magic/visual.json).

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>data/magic/visual.json: цвет, фигура, движение, анимация сбоя.</summary>
    public sealed class MagicVisualRules
    {
        public Dictionary<string, string> AspectColor, MaterialColor, Geometry, Motion, Failure;
        /// <summary>Ниже этой стабильности заклинание видно дрожит.</summary>
        public double UnstableFrom;
        /// <summary>Клавиши слотов и круга.</summary>
        public List<string> SlotKeys;
        public string RadialKey;

        /// <summary>Проверить против книги блоков и сбоев и собрать.</summary>
        public static MagicVisualRules Create(Json v, BlockBook book)
        {
            var c = new DataCheck();
            foreach (var a in book.World.AspectOrder) c.Need(Js.Truthy(v["aspectColor"][a]), $"visual.json → aspectColor: нет цвета аспекта «{a}»");
            foreach (var id in v["motion"].Keys) c.Need(id.StartsWith("_", StringComparison.Ordinal) || book.ById.ContainsKey(id), $"visual.json → motion: нет блока «{id}»");
            foreach (var f in book.Failures) c.Need(Js.Truthy(v["failure"][f.Id]), $"visual.json → failure: нет анимации сбоя «{f.Id}»");
            c.Need(DataCheck.Gt(v["unstableFrom"], 0) && DataCheck.Le(v["unstableFrom"], 1), "visual.json → unstableFrom: от 0 до 1");
            c.Need(v["slots"]["keys"].Count > 0, "visual.json → slots.keys: нужны клавиши");
            c.ThrowIfAny("data/magic/visual.json");
            return new MagicVisualRules
            {
                AspectColor = DataCheck.StringMap(v["aspectColor"]),
                MaterialColor = DataCheck.StringMap(v["materialColor"]),
                Geometry = DataCheck.StringMap(v["geometry"]),
                Motion = DataCheck.StringMap(v["motion"]),
                Failure = DataCheck.StringMap(v["failure"]),
                UnstableFrom = v["unstableFrom"].AsNumber,
                SlotKeys = DataCheck.Strings(v["slots"]["keys"]),
                RadialKey = v["slots"]["radialKey"].AsString,
            };
        }
    }

    /// <summary>Вид заклинания: из параметров, без эффектов «под конкретное заклинание».</summary>
    public sealed class SceneVisual
    {
        public string Color, Geometry;
        public double Scale;
        public List<string> Motion;
        /// <summary>Уровни усилителей по порядку.</summary>
        public List<double> Amplifiers;
        /// <summary>0 — ровное, 1 — вот-вот сорвётся.</summary>
        public double Unstable;
    }

    /// <summary>Имя сбоя и id его анимации.</summary>
    public sealed class SceneFailure
    {
        public string Id, Name;
    }

    /// <summary>Заклинание для сцены: числа посчитало ядро, здесь — что показать и что сделать с миром и целью.</summary>
    public sealed class SceneCast
    {
        /// <summary>Цепочка как записана ядром (у врага — как в combat.json).</summary>
        public string Chain;
        public double Cost, CastTime, TotalPower;
        /// <summary>Лечит — силой заклинания, бьёт — уроном от вещества, иначе 0.</summary>
        public double PowerPerTarget;
        /// <summary>Ничего не попало в мир.</summary>
        public bool Empty;
        /// <summary>Без странностей.</summary>
        public bool Clean;
        /// <summary>След для мира (метки, реакции, форма); null — ничего не вышло.</summary>
        public WorldImpact Impact;
        /// <summary>Состояния цели (combat.json → states).</summary>
        public List<string> Applies;
        /// <summary>Первое условие-ставка или null.</summary>
        public Block Condition;
        /// <summary>Сбой или null.</summary>
        public SceneFailure Backfire;
        /// <summary>null — сцена показывает рассыпавшиеся руны.</summary>
        public SceneVisual Visual;
        /// <summary>Переместить мага в точку попадания.</summary>
        public bool Teleport;
        public Summon Summon;
        public CharmEffect Charm;
        public TimeStopEffect TimeStop;
        public DispelEffect Dispel;
        public RaiseEffect Raise;
        public Enchant Enchant;
        /// <summary>Кому: enemy, self, any.</summary>
        public string TargetSide;
        /// <summary>Куда: forward, enemy, weapon или null (на себя).</summary>
        public string Aim;
        /// <summary>Что считало ядро — гримуару и журналу.</summary>
        public SpellCast Spell;
    }

    /// <summary>Условие-ставка по цели: сработало ли, множитель силы, отсрочка в секундах.</summary>
    public struct SceneBet
    {
        public bool Met;
        public double Mul, Delay;
        public string Reason;
    }
}
