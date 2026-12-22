// Компонент на префабе призванного существа (собирает Editor/SummonBuilder.cs): отдельный файл — иначе Unity не свяжет скрипт с префабом.
using UnityEngine;

namespace OpenFW.Game
{
    /// <summary>На префабе существа: клипы в порядке SummonLook.Clips и то, что нужно виду.</summary>
    [DisallowMultipleComponent]
    public class SummonRig : MonoBehaviour
    {
        public Animator animator;
        public AnimationClip[] clips;
        public Renderer[] renderers;
        [Tooltip("Рост модели, м")] public float height = 3f;
    }
}
