from cloud_skydive.instant_grammar import parse_instant_command


def test_instant_commands_match_fast() -> None:
    res = parse_instant_command("scroll down")
    assert res.matched is True
    assert res.command == "scroll_down"
    assert res.decision_latency_ms < 5.0

    assert parse_instant_command("next tab").command == "next_tab"
    assert parse_instant_command("go back").command == "go_back"
    assert parse_instant_command("STOP!").command == "stop"
    assert parse_instant_command("again").command == "repeat_last"


def test_complex_tasks_bypass_grammar() -> None:
    res = parse_instant_command("open GitHub and export the monthly invoice CSV")
    assert res.matched is False
