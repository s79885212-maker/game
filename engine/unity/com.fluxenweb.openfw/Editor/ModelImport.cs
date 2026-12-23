// Настройки импорта моделей из art/models (Assets/OpenFW/Models): меш читаемый (Read/Write), иначе PropBuilder
// не сольёт уровни деревьев россыпи в один меш для Terrain. Атлас листвы природы (nature/textures): мип-уровни
// сохраняют покрытие по альфе — крона вдали не редеет и не «тает» (порог 0,5, как _Cutoff в OpenFW/ToonNature).
// Остальное — по умолчанию Unity. Не проверено в Unity на момент написания.
using UnityEditor;

namespace OpenFW.Import
{
    public class ModelImport : AssetPostprocessor
    {
        void OnPreprocessModel()
        {
            if (!assetPath.StartsWith(ModelLibrary.Root + "/")) return;
            ModelImporter importer = assetImporter as ModelImporter;
            if (importer == null) return;
            importer.isReadable = true;
            // Руины: атлас один, а материалы разные (камень и свечение) — имена нужны из файла, а не по картинке (ModelMaterials).
            if (assetPath.StartsWith(ModelLibrary.Root + "/ruins/")) importer.materialName = ModelImporterMaterialName.BasedOnMaterialName;
        }

        void OnPreprocessTexture()
        {
            TextureImporter t = assetImporter as TextureImporter;
            if (t == null) return;
            if (assetPath.StartsWith(ModelLibrary.Root + "/summons/")) Summons(t);
            if (assetPath == ModelLibrary.Root + "/ruins/textures/waterfall.png") t.alphaIsTransparency = true; // края струй без тёмной каймы
            if (!assetPath.StartsWith(ModelLibrary.Root + "/nature/textures/")) return;
            t.alphaIsTransparency = true;
            t.mipmapEnabled = true;
            t.mipMapsPreserveCoverage = true;
            t.alphaTestReferenceValue = 0.5f;
            t.wrapMode = UnityEngine.TextureWrapMode.Clamp;
        }

        /// <summary>Карты призванных существ: нормали — как нормали, шероховатость — линейная; частицы — белые с альфой.</summary>
        void Summons(TextureImporter t)
        {
            string name = System.IO.Path.GetFileNameWithoutExtension(assetPath);
            t.mipmapEnabled = true;
            t.maxTextureSize = 2048;
            if (name.EndsWith("_normal")) t.textureType = TextureImporterType.NormalMap;
            else if (name.EndsWith("_roughness")) t.sRGBTexture = false;
            else if (assetPath.Contains("/particles/"))
            {
                t.alphaIsTransparency = true;
                t.wrapMode = UnityEngine.TextureWrapMode.Clamp;
            }
            else t.alphaIsTransparency = true; // у пламени альфа — форма языков
        }
    }
}
