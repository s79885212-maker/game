// Призванные существа в сцене: заводит по фигуре (SummonFigure) на каждое существо ядра и убирает, когда оно растаяло.
// Моделей нет (долина импортирована раньше или нет glTFast) — простые фигуры из data/summons.json → fallback.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(200)]
    [DisallowMultipleComponent]
    public class AllyViews : MonoBehaviour
    {
        [Tooltip("Игра; пусто — найдётся на этом объекте")] public GameWorld game;

        readonly List<SummonFigure> figures = new List<SummonFigure>();
        MaterialPropertyBlock block;
        SummonModels models;
        SummonSky sky;
        bool ready;

        void Awake()
        {
            if (game == null) game = GetComponent<GameWorld>();
            block = new MaterialPropertyBlock();
        }

        void Update()
        {
            if (game == null || game.Core == null || game.Core.SummonLook == null || game.Data == null) return;
            if (!ready)
            {
                ready = true;
                models = game.valley.GetComponent<SummonModels>();
                sky = new SummonSky(transform, game.Core.SummonLook);
                if (models == null) Debug.LogWarning("[OpenFW] Нет моделей призванных существ — переимпортируйте долину (OpenFW → Импорт долины…). Пока — простые фигуры.");
            }
            foreach (Ally a in game.Core.Allies.List) if (!Shown(a)) figures.Add(new SummonFigure(game, a, models, transform));
            if (figures.Count == 0) return;

            Camera cam = Camera.main;
            Vector3 eye = cam != null ? cam.transform.position : Vector3.zero;
            sky.Update(figures[figures.Count - 1].Position);
            for (int i = figures.Count - 1; i >= 0; i--)
            {
                figures[i].Update(game, block, eye);
                if (!figures[i].Finished) continue;
                figures[i].Destroy();
                figures.RemoveAt(i);
            }
        }

        bool Shown(Ally a)
        {
            foreach (SummonFigure f in figures) if (ReferenceEquals(f.Ally, a)) return true;
            return false;
        }

        void OnDestroy()
        {
            foreach (SummonFigure f in figures) f.Destroy();
            figures.Clear();
        }
    }
}
