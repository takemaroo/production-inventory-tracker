using System.Text;

namespace InventoryTracker.Api.Auth;

/// <summary>
/// Decision #326: the length limit ASP.NET Core Identity puts, since 10.0.16, on the text it normalises to look a user
/// up by email or user name. Every place that hands an email to Identity checks it here first, so an email over the
/// limit gets a clear refusal instead of a <c>500</c>.
/// </summary>
/// <remarks>
/// <para>
/// <b>What "normalising" is.</b> Identity finds users by an upper-cased copy of the email (<c>NormalizedEmail</c>,
/// <c>NormalizedUserName</c>), so "Ana@Example.com" and "ana@example.com" are the same account. Its
/// <c>UpperInvariantLookupNormalizer</c> makes that copy: it applies Unicode normalisation (so an "é" typed as one
/// character and an "é" typed as "e" plus an accent compare equal), then upper-cases the text.
/// </para>
/// <para>
/// <b>Why there is a limit.</b> Unicode normalisation of long, crafted text can cost a lot of CPU
/// (CVE-2026-133289). Identity 10.0.16 therefore throws <see cref="InvalidOperationException"/> ("The name is too
/// long to normalize") for text that contains any character outside ASCII (above U+007F) and is longer than 256 UTF-16
/// code units. Plain ASCII text needs no Unicode normalisation, so it has no such limit. Microsoft does not document
/// the exact rule; it was measured against the 10.0.16 package (255 to 257 code units, U+007F and U+0080, emoji,
/// Cyrillic, a lone surrogate), and <c>IdentityLookupLimitTests</c> checks this method against the real normaliser,
/// so a future Identity version that moves the limit fails that test.
/// </para>
/// <para>
/// <b>Code units, not characters.</b> The app's own text limits count Unicode code points, so an emoji is one
/// character (decision #116, <see cref="InventoryTracker.Api.Common.Validation.Text.Length"/>). This limit counts UTF-16 code units
/// (<see cref="string.Length"/>), in which an emoji is two. So an email of 256 characters that holds an emoji is too
/// long for Identity, and decision #326 amends #116 for emails only.
/// </para>
/// </remarks>
public static class IdentityLookupLimit
{
    /// <summary>The most UTF-16 code units Identity 10.0.16 normalises in a text that is not plain ASCII.</summary>
    public const int MaxNonAsciiCodeUnits = 256;

    /// <summary>
    /// True when Identity can normalise <paramref name="value"/> for a look-up: it is at most
    /// <see cref="MaxNonAsciiCodeUnits"/> UTF-16 code units long, or it is plain ASCII of any length.
    /// </summary>
    public static bool CanNormalize(string value) =>
        value.Length <= MaxNonAsciiCodeUnits || Ascii.IsValid(value);
}
