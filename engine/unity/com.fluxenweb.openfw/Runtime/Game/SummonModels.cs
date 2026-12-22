// Готовые модели призванных существ и материалы их частиц: складывает импорт долины (Editor/SummonBuilder.cs) на объект Valley,
// читает AllyViews. Ссылки отсюда заодно берут шейдеры существ в сборку игры.
using System;
using UnityEngine;

namespace OpenFW.Game
{
    [DisallowMultipleComponent]
    public class SummonModels : MonoBehaviour
    {
        [Serializable] public class Model { public string id; public SummonRig prefab; }
        [Serializable] public class Effect { public string id; public Material material; }

        public Model[] models = new Model[0];
        public Effect[] effects = new Effect[0];
        [Tooltip("Материал простых фигур и призраков")] public Material figure;

        public SummonRig ModelOf(string id)
        {
            foreach (Model m in models) if (m.id == id) return m.prefab;
            return null;
        }

        public Material EffectOf(string id)
        {
            foreach (Effect e in effects) if (e.id == id) return e.material;
            return null;
        }
    }
}
