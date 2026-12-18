// Настройки панели UI Toolkit для интерфейса игры (гримуар): тема Unity по умолчанию и масштаб под экран.
// Unity даёт тему только файлом .tss в проекте — создаём его и PanelSettings один раз в Assets/OpenFW/UI
// (не в Generated: их не нужно пересоздавать при каждом импорте долины).
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

namespace OpenFW.Import
{
    public static class GamePanel
    {
        const string Dir = "Assets/OpenFW/UI";
        const string ThemePath = Dir + "/OpenFWTheme.tss";
        const string PanelPath = Dir + "/OpenFWPanel.asset";

        /// <summary>PanelSettings с темой по умолчанию: есть — берём, нет — создаём.</summary>
        public static PanelSettings Get()
        {
            PanelSettings panel = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelPath);
            if (panel != null) return panel;
            Directory.CreateDirectory(Dir);
            if (!File.Exists(ThemePath))
            {
                // То же, что Assets → Create → UI Toolkit → Default Runtime Theme File.
                File.WriteAllText(ThemePath, "@import url(\"unity-theme://default\");\nVisualElement {}\n");
                AssetDatabase.ImportAsset(ThemePath, ImportAssetOptions.ForceSynchronousImport);
            }
            panel = ScriptableObject.CreateInstance<PanelSettings>();
            panel.themeStyleSheet = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(ThemePath);
            panel.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panel.referenceResolution = new Vector2Int(1600, 900);
            AssetDatabase.CreateAsset(panel, PanelPath);
            AssetDatabase.SaveAssets();
            if (panel.themeStyleSheet == null) Debug.LogWarning("OpenFW: тема UI Toolkit не загрузилась (" + ThemePath + ") — гримуар будет без темы.");
            return panel;
        }
    }
}
