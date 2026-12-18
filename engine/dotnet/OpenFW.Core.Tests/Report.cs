// Отчёт сверки с golden: собирает расхождения по всем случаям; в конце — один провал со списком первых.

using System.Collections.Generic;
using NUnit.Framework;
using OpenFW.Core;

namespace OpenFW.Tests
{
    internal sealed class Report
    {
        private const int MaxReport = 15;
        private readonly List<string> _lines = new List<string>();
        public int Failed;
        public int Checked;

        public void Check(Json expected, Json actual, string what)
        {
            Checked++;
            var diff = JsonCompare.Diff(expected, actual);
            if (diff.Count == 0) return;
            Failed++;
            if (_lines.Count < MaxReport) _lines.Add($"{what}\n    " + string.Join("\n    ", diff));
        }

        public void Done(string name)
        {
            TestContext.Out.WriteLine($"{name}: проверено {Checked}, не совпало {Failed}");
            Assert.That(Checked, Is.GreaterThan(0), $"{name}: в golden нет случаев");
            if (Failed > 0) Assert.Fail($"{name}: не совпало {Failed} из {Checked}\n" + string.Join("\n", _lines));
        }
    }
}
