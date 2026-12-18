// Проверка игры на ядре C# без рук: импорт долины, герой с игрой у лагеря врагов, Play, каст по слотам и удар мечом
// «сами», снимки с камеры героя и журнал в лог. Не входит в пакет: скопируйте в Assets/Editor/ тестового проекта.
//
// Запуск (≈60 с, без -nographics и без -quit — Play идёт кадрами, выход сам):
//   Unity -batchmode -projectPath <проект> -executeMethod DevPlay.Run -logFile <лог> \
//         -openfwTerrain <репозиторий>/build/terrain -openfwShots <папка для png> [-openfwCamp wolves]
// В логе: «DEVPLAY …» — что происходило, в конце «DEVPLAY done».
using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Object = UnityEngine.Object;

public static class DevPlay
{
    static string shots;
    static double readyAt = -1;
    static int step;
    static bool flightShot;
    static OpenFW.Game.GameWorld world;
    static OpenFW.Game.HeroMagic magic;

    public static void Run()
    {
        string terrain = Arg("-openfwTerrain");
        shots = Arg("-openfwShots");
        string camp = Arg("-openfwCamp") ?? "wolves";
        if (terrain == null || shots == null) { Debug.LogError("DEVPLAY нужны -openfwTerrain и -openfwShots"); EditorApplication.Exit(1); return; }
        Directory.CreateDirectory(shots);

        EditorSettings.asyncShaderCompilation = false;
        // Без перезагрузки домена при входе в Play — иначе статические поля и подписка ниже пропадут.
        EditorSettings.enterPlayModeOptionsEnabled = true;
        EditorSettings.enterPlayModeOptions = EnterPlayModeOptions.DisableDomainReload | EnterPlayModeOptions.DisableSceneReload;
        EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
        Type.GetType("OpenFW.Import.ValleyImporter, OpenFW.Editor").GetMethod("Import").Invoke(null, new object[] { terrain });
        Type.GetType("OpenFW.Import.HeroSetup, OpenFW.Editor").GetMethod("AddHero", BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, null);

        // Герой — в 16 м от лагеря, лицом к нему.
        OpenFW.HeroController hero = Object.FindAnyObjectByType<OpenFW.HeroController>();
        Vector3 c = Point(camp);
        Vector3 from = c + new Vector3(-16f, 0f, -4f);
        Terrain t = Terrain.activeTerrain;
        from.y = t.SampleHeight(from) + t.transform.position.y + 0.1f;
        hero.transform.position = from;
        Vector3 look = c - from;
        look.y = 0f;
        hero.transform.rotation = Quaternion.LookRotation(look);
        Debug.Log("DEVPLAY герой у лагеря " + camp + ": " + from);

        EditorApplication.update += Tick;
        EditorApplication.EnterPlaymode();
    }

    static void Tick()
    {
        if (!EditorApplication.isPlaying) return;
        if (uiShot != null && Time.frameCount % 3 == 0)
        {
            RenderTexture.active = uiShot;
            var tex = new Texture2D(uiShot.width, uiShot.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, uiShot.width, uiShot.height), 0, 0);
            tex.Apply();
            File.WriteAllBytes(Path.Combine(shots, "play_grimoire.png"), tex.EncodeToPNG());
            RenderTexture.active = null;
            uiShot = null;
        }
        if (world == null)
        {
            world = Object.FindAnyObjectByType<OpenFW.Game.GameWorld>();
            magic = Object.FindAnyObjectByType<OpenFW.Game.HeroMagic>();
            return;
        }
        double now = Time.timeAsDouble;
        if (world.Error != null) { Debug.LogError("DEVPLAY " + world.Error); Finish(1); return; }
        if (world.Core == null) return;
        if (readyAt < 0)
        {
            readyAt = now;
            Debug.Log("DEVPLAY ядро готово к " + now.ToString("0.0") + " с; врагов " + world.Core.Combat.Enemies.List.Count);
            Shot("play_start");
        }
        double t = now - readyAt;
        var warrior = magic.GetComponent<OpenFW.Game.HeroWarrior>();
        // Сценарий по времени: слоты по очереди, призыв голема, приёмы меча, рывок, броня, усиление, гримуар.
        if (step < 5 && t > 1.0 + step * 1.6)
        {
            bool ok = magic.CastSlot(step);
            Debug.Log("DEVPLAY слот " + step + " (" + magic.Slots[step] + "): " + (ok ? "колдует" : "нельзя") + "; мана " + magic.Pool.Energy(now).ToString("0"));
            step++;
        }
        else if (step == 1 && !flightShot && t > 1.75) { flightShot = true; Shot("play_flight"); }
        else if (step == 5 && t > 9.0)
        {
            Debug.Log("DEVPLAY призыв: " + magic.CastChain("TERRA-STONE-SUMMON-FORWARD", false));
            step++;
        }
        else if (step >= 6 && step < 12 && t > 10.0 + (step - 6) * 0.9)
        {
            if (step == 8) { Debug.Log("DEVPLAY усиление: M"); Toggle(warrior); }
            Debug.Log("DEVPLAY приём " + ((step - 6) % 3) + ": " + warrior.Move((step - 6) % 3));
            step++;
        }
        else if (step == 12 && t > 15.6)
        {
            Debug.Log("DEVPLAY рывок: " + warrior.Dodge(now));
            Shot("play_fight");
            step++;
        }
        else if (step == 13 && t > 16.2)
        {
            var g = magic.GetComponent<OpenFW.Game.Grimoire>();
            g.Show(true);
            UiShot(g);
            step++;
        }
        else if (step == 14 && t > 16.8)
        {
            Report(now);
            step++;
        }
        else if (step == 15 && t > 17.2) Finish(0);
    }

    static void Toggle(OpenFW.Game.HeroWarrior w)
    {
        // Усиление включается клавишей; без клавиатуры — тем же методом, что зовёт клавиша (через отражение).
        typeof(OpenFW.Game.HeroWarrior).GetMethod("SetInner", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(w, new object[] { true, "Усиление (DevPlay)" });
    }

    /// <summary>Снимок гримуара: панель UI Toolkit рисуется в свою текстуру на следующем кадре.</summary>
    static void UiShot(OpenFW.Game.Grimoire g)
    {
        var docs = g.GetComponent<UnityEngine.UIElements.UIDocument>();
        var rt = new RenderTexture(1600, 900, 24, RenderTextureFormat.ARGB32);
        docs.panelSettings.targetTexture = rt;
        docs.panelSettings.clearColor = true;
        docs.panelSettings.colorClearValue = new Color(0.2f, 0.3f, 0.25f);
        uiShot = rt;
    }

    static RenderTexture uiShot;

    static void Report(double now)
    {
        var core = world.Core;
        Debug.Log("DEVPLAY герой: здоровье " + core.Combat.Hero.Hp.ToString("0") + " / " + core.Combat.Hero.MaxHp + ", жив " + core.Combat.Hero.Alive);
        foreach (var e in core.Combat.Enemies.List)
        {
            if (e.Mode == OpenFW.World.EnemyMode.Idle && e.Hp >= e.MaxHp) continue;
            Debug.Log("DEVPLAY враг " + e.Id + " " + e.Kind.Name + ": " + e.Mode + ", здоровье " + e.Hp.ToString("0.0") + ", состояния " + string.Join(",", e.States.Tags));
        }
        foreach (var l in magic.Log.Lines) Debug.Log("DEVPLAY журнал: " + l.Text);
        Debug.Log("DEVPLAY клеток магии на земле: " + core.Ground.ActiveCells + ", существ " + core.Allies.List.Count);
        var spots = Object.FindAnyObjectByType<OpenFW.Game.GroundSpots>();
        var mf = spots != null ? spots.GetComponent<MeshFilter>() : null;
        Debug.Log("DEVPLAY пятна: вершин " + (mf != null ? mf.sharedMesh.vertexCount : -1) + ", броня " + core.Defense.Armor.Name);
    }

    static void Finish(int code)
    {
        EditorApplication.update -= Tick;
        Debug.Log("DEVPLAY done");
        EditorApplication.Exit(code);
    }

    static void Shot(string name)
    {
        Camera cam = Camera.main;
        if (cam == null) return;
        var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
        RenderTexture old = cam.targetTexture;
        cam.targetTexture = rt;
        cam.Render();
        RenderTexture.active = rt;
        var tex = new Texture2D(1280, 720, TextureFormat.RGB24, false);
        tex.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0);
        tex.Apply();
        File.WriteAllBytes(Path.Combine(shots, name + ".png"), tex.EncodeToPNG());
        RenderTexture.active = null;
        cam.targetTexture = old;
        Object.Destroy(rt);
        Object.Destroy(tex);
    }

    static Vector3 Point(string id)
    {
        foreach (OpenFW.AreaPoint p in Object.FindObjectsByType<OpenFW.AreaPoint>())
            if (p.id == id) return p.transform.position;
        Debug.LogWarning("DEVPLAY нет точки " + id);
        return Vector3.zero;
    }

    static string Arg(string name)
    {
        string[] a = Environment.GetCommandLineArgs();
        for (int i = 0; i < a.Length - 1; i++) if (a[i] == name) return a[i + 1];
        return null;
    }
}
