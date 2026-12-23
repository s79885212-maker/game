// Модели врагов-зверей (волк, болотник): складывает импорт долины (Editor/CreatureBuilder.cs), читает EnemyViews.
// У врага без модели остаётся фигура из combat.json → enemies → parts.
using System;
using UnityEngine;

namespace OpenFW.Game
{
    [DisallowMultipleComponent]
    public class CreatureModels : MonoBehaviour
    {
        [Serializable] public class Model { [Tooltip("Вид врага из combat.json")] public string enemy; public GameObject prefab; }

        public Model[] models = new Model[0];

        public GameObject ModelOf(string enemy)
        {
            foreach (Model m in models) if (m.enemy == enemy) return m.prefab;
            return null;
        }
    }
}
