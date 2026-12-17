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
        if (!flightShot && step == 1 && t > 1.75) { flightShot = true; Shot("play_flight"); }
        // Сценарий: огонь, лёд, молния, лечение, яд — по очереди, потом мечом, пока враги рядом.
        if (step < 5 && t > 1.0 + step * 1.6)
        {
            bool ok = magic.CastSlot(step);
            Debug.Log("DEVPLAY слот " + step + " (" + magic.Slots[step] + "): " + (ok ? "колдует" : "нельзя") + "; мана " + magic.Pool.Energy(now).ToString("0"));
            if (step == 0) Shot("play_cast");
            step++;
        }
        else if (step >= 5 && step < 12 && t > 9.0 + (step - 5) * 0.9)
        {
            magic.Swing();
            step++;
        }
        else if (step == 12 && t > 16)
        {
            Shot("play_fight");
            Report(now);
            step++;
        }
        else if (step == 13 && t > 17) Finish(0);
    }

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
        Debug.Log("DEVPLAY клеток магии на земле: " + core.Ground.ActiveCells);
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
