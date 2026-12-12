// Мелочи JavaScript в C#: округление, числа в тексте, JSON туда и обратно.

using NUnit.Framework;
using OpenFW.Core;

namespace OpenFW.Tests
{
    public class JsTests
    {
        [TestCase(2.5, 3)]
        [TestCase(-2.5, -2)]
        [TestCase(0.49999999999999994, 0)]
        [TestCase(1.005 * 100, 100)]
        [TestCase(-0.4, 0)]
        public void Round_LikeJavaScript(double x, double expected) => Assert.That(Js.Round(x), Is.EqualTo(expected));

        [TestCase(0, "0")]
        [TestCase(10, "10")]
        [TestCase(-3, "-3")]
        [TestCase(1.15, "1.15")]
        [TestCase(0.1 + 0.2, "0.30000000000000004")]
        [TestCase(1e21, "1e+21")]
        [TestCase(123456789012345680000.0, "123456789012345680000")]
        [TestCase(0.000001, "0.000001")]
        [TestCase(1e-7, "1e-7")]
        [TestCase(2.5e-8, "2.5e-8")]
        [TestCase(1.7976931348623157e308, "1.7976931348623157e+308")]
        public void NumberToString_LikeJavaScript(double x, string expected) => Assert.That(Js.NumberToString(x), Is.EqualTo(expected));

        [Test]
        public void ToUint32_LikeJavaScript()
        {
            Assert.That(Js.ToUint32(-1), Is.EqualTo(4294967295u));
            Assert.That(Js.ToUint32(4294967296.0 + 5), Is.EqualTo(5u));
            Assert.That(Js.ToUint32(123.7), Is.EqualTo(123u));
        }

        [Test]
        public void Json_RoundTrip_KeepsKeyOrder()
        {
            var j = JsonReader.Parse("{\"b\":1,\"a\":[true,null,\"т\\n\"],\"c\":{\"x\":-0.5}}");
            Assert.That(j.ToString(), Is.EqualTo("{\"b\":1,\"a\":[true,null,\"т\\n\"],\"c\":{\"x\":-0.5}}"));
            Assert.That(j["нет"].IsUndefined, Is.True);
            Assert.That(j["a"][5].IsUndefined, Is.True);
        }

        [Test]
        public void Str_LikeTemplateString()
        {
            Assert.That(Js.Str(Json.Undefined), Is.EqualTo("undefined"));
            Assert.That(Js.Str(Json.Null), Is.EqualTo("null"));
            Assert.That(Js.Str(JsonReader.Parse("[1,\"a\",null]")), Is.EqualTo("1,a,"));
        }
    }
}
