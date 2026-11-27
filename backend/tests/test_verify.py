from verify import confidence, needs_careful_review, normalise, verify_quote

PAGES = {
    1: "Preamble. Regulated entities shall report cyber incidents to CERT-In within six hours.",
    2: "4.2(b) The Board shall review the infor-\nmation security policy at least annually.",
    3: "Other text about “vendors” and   outsourcing arrangements.",
}


def test_verbatim_on_cited_page_scores_one():
    r = verify_quote("report cyber incidents to CERT-In within six hours", PAGES, 1)
    assert (r.score, r.page) == (1.0, 1)


def test_hyphenation_and_whitespace_scores_half():
    r = verify_quote("The Board shall review the information security policy at least annually.", PAGES, 2)
    assert (r.score, r.page) == (0.5, 2)


def test_curly_quotes_normalised():
    r = verify_quote('about "vendors" and outsourcing', PAGES, 3)
    assert r.score == 0.5


def test_wrong_cited_page_still_found():
    r = verify_quote("report cyber incidents to CERT-In within six hours", PAGES, 3)
    assert (r.score, r.page) == (1.0, 1)


def test_fabricated_quote_scores_zero_and_is_flagged():
    r = verify_quote("Banks must adopt quantum-safe encryption by 2030 without exception.", PAGES, 1)
    assert r.score == 0.0 and r.page is None
    assert needs_careful_review(confidence(0.95, r.score, 0.8))


def test_empty_quote_scores_zero():
    assert verify_quote("   ", PAGES, 1).score == 0.0


def test_confidence_formula_and_clamp():
    assert confidence(0.82, 1.0, 0.5) == round(0.4 * 0.82 + 0.4 + 0.1, 4)
    assert confidence(5, 5, 5) == 1.0


def test_line_wrap_only_difference_is_still_verbatim():
    pages = {1: "Where obtaining of the source code is not\n   possible, REs shall put in place a\n escrow."}
    r = verify_quote("Where obtaining of the source code is not possible, REs shall put in place a escrow.", pages, 1)
    assert r.score == 1.0


def test_real_compound_hyphen_at_line_end_is_matched():
    pages = {1: "REs shall establish a Board-\nlevel IT Strategy Committee for oversight of all IT matters."}
    r = verify_quote("REs shall establish a Board-level IT Strategy Committee", pages, 1)
    assert r.score >= 0.5


def test_footnote_digit_and_watermark_noise_scores_half_not_zero():
    pages = {1: "REs shall establish a Board-level IT Strategy Committee (ITSC)8.   (b)  While constituting "
                "the ITSC,WithdrawnREs shall ensure: (i) Minimum of three directors as members;"}
    r = verify_quote("REs shall establish a Board-level IT Strategy Committee (ITSC). While constituting "
                     "the ITSC, REs shall ensure: (i) Minimum of three directors as members;", pages, 1)
    assert 0.25 <= r.score <= 0.5


def test_quote_spanning_a_page_break_with_a_printed_page_number_is_verbatim():
    pages = {12: "(f) REs shall obtain the source codes from their vendors. Where this is not possible,\n"
                 "REs shall put in place a\n\n\n        12",
             13: "source code escrow arrangement or other arrangements to mitigate the risk.\n(g) Next clause."}
    q = ("REs shall obtain the source codes from their vendors. Where this is not possible, REs shall put in "
         "place a source code escrow arrangement or other arrangements to mitigate the risk.")
    r = verify_quote(q, pages, 12)
    assert (r.score, r.page) == (1.0, 12)  # reported where the clause starts


def test_page_break_quote_found_even_when_the_cited_page_is_the_second_one():
    pages = {1: "intro\n\n 1", 2: "clause begins here and carries on\n\n 2", 3: "to the next page where it ends."}
    r = verify_quote("clause begins here and carries on to the next page where it ends.", pages, 3)
    assert r.score == 1.0 and r.page == 2


def test_fabricated_quote_is_still_not_found_across_page_breaks():
    pages = {1: "Entities shall keep logs.\n\n 1", 2: "Logs are kept for ninety days.\n\n 2"}
    assert verify_quote("Banks must adopt quantum-safe encryption by 2030 without exception.", pages, 1).score == 0.0


def test_normalise_joins_hyphenated_words():
    assert normalise("infor-\nmation") == "information"
