// Клипы зверей: одно правило для мирных (CreatureLife) и врагов с моделью (Game/EnemyViews).
// Animation — legacy-клипы (так собирает Editor/CreatureBuilder.cs); Animator — если модель поставили руками.
// Клипа нет у вида — играется похожий, как в песочнице (web/valley-creatures.js → FALLBACK).
using System.Collections.Generic;
using UnityEngine;

namespace OpenFW
{
    public static class CreatureClips
    {
        static readonly Dictionary<string, string> Fallback = new Dictionary<string, string>
        {
            { "run", "walk" }, { "alert", "idle" }, { "graze", "idle" }, { "hide", "idle" },
            { "hurt", "idle" }, { "rest", "idle" }, { "eat", "graze" }, { "death", "idle" }, { "attack", "idle" },
        };

        /// <summary>Эти клипы играются один раз и замирают на последнем кадре.</summary>
        static bool Once(string clip)
        {
            return clip == "attack" || clip == "hurt" || clip == "death" || clip == "hide" || clip == "rest";
        }

        /// <summary>Плавно включить клип (разовый — с начала). Возвращает его длину, с; 0 — играть нечего.</summary>
        public static float Play(Transform body, string clip, float fade = 0.25f)
        {
            Animation anim = body.GetComponentInChildren<Animation>();
            if (anim != null)
            {
                string f;
                string name = anim[clip] != null ? clip : Fallback.TryGetValue(clip, out f) && anim[f] != null ? f : "idle";
                AnimationState s = anim[name];
                if (s == null) return 0f;
                bool once = Once(name);
                s.wrapMode = once ? WrapMode.ClampForever : WrapMode.Loop;
                if (once) s.time = 0f;
                anim.CrossFade(name, fade);
                return s.length;
            }
            Animator animator = body.GetComponentInChildren<Animator>();
            if (animator == null) return 0f;
            int hash = Animator.StringToHash(clip);
            string fb;
            if (!animator.HasState(0, hash) && Fallback.TryGetValue(clip, out fb)) hash = Animator.StringToHash(fb);
            if (animator.HasState(0, hash)) animator.CrossFadeInFixedTime(hash, fade);
            return 0f;
        }
    }
}
