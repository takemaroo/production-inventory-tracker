using InventoryTracker.Api.Auth;
using Microsoft.AspNetCore.Identity;

namespace InventoryTracker.Api.Tests.Unit.Auth;

/// <summary>
/// Decision #326: <see cref="IdentityLookupLimit.CanNormalize"/> agrees with Identity's real
/// <see cref="UpperInvariantLookupNormalizer"/> on both sides of its limit. Microsoft does not document the limit, so
/// this test is what notices if a later Identity version moves it: one of these cases would then disagree.
/// </summary>
public class IdentityLookupLimitTests
{
    private const string Cheese = "\U0001F9C0";

    /// <summary>
    /// Decision #326: text with a character outside ASCII may be at most 256 UTF-16 code units; plain ASCII has no
    /// limit. For each case, the helper's answer is the same as whether Identity's normaliser succeeds, for emails and
    /// for user names.
    /// </summary>
    [Theory]
    [InlineData("ascii-300", true)]
    [InlineData("ascii-255-plus-e-acute", true)] // 256 code units
    [InlineData("ascii-256-plus-e-acute", false)] // 257 code units
    [InlineData("ascii-256-plus-U+007F", true)] // U+007F is still ASCII
    [InlineData("ascii-256-plus-U+0080", false)] // U+0080 is the first character outside it
    [InlineData("emoji-128", true)] // 256 code units
    [InlineData("emoji-129", false)] // 258 code units
    [InlineData("cyrillic-256", true)]
    [InlineData("cyrillic-257", false)]
    [InlineData("ascii-256-plus-lone-surrogate", false)]
    public void Helper_matches_identity_normaliser(string sample, bool expected)
    {
        var text = Sample(sample);
        var normalizer = new UpperInvariantLookupNormalizer();

        Assert.Equal(expected, IdentityLookupLimit.CanNormalize(text));
        Assert.Equal(expected, Succeeds(() => normalizer.NormalizeEmail(text)));
        Assert.Equal(expected, Succeeds(() => normalizer.NormalizeName(text)));
    }

    /// <summary>The text for each named case above.</summary>
    private static string Sample(string name) => name switch
    {
        "ascii-300" => new string('a', 300),
        "ascii-255-plus-e-acute" => new string('a', 255) + "é",
        "ascii-256-plus-e-acute" => new string('a', 256) + "é",
        "ascii-256-plus-U+007F" => new string('a', 256) + "\u007F",
        "ascii-256-plus-U+0080" => new string('a', 256) + "\u0080",
        "emoji-128" => string.Concat(Enumerable.Repeat(Cheese, 128)),
        "emoji-129" => string.Concat(Enumerable.Repeat(Cheese, 129)),
        "cyrillic-256" => new string('ж', 256),
        "cyrillic-257" => new string('ж', 257),
        "ascii-256-plus-lone-surrogate" => new string('a', 256) + "\uD83E",
        _ => throw new ArgumentOutOfRangeException(nameof(name), name, "Unknown sample."),
    };

    /// <summary>True when <paramref name="normalize"/> returns; false when Identity refuses the text as too long.</summary>
    private static bool Succeeds(Func<string?> normalize)
    {
        try
        {
            normalize();
            return true;
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }
}
