from racing_env.heldout import EarlyStop, HeldOutResult, Outcome, segment_names, summarise


def entry(completion, seconds):
    return {"completion": completion, "mean_completion_s": seconds, "reasons": {}}


def test_score_is_the_weakest_segment_then_the_lower_time():
    better = HeldOutResult({"a": entry(0.9, 30.0), "b": entry(1.0, 20.0)}, 1.0)
    faster = HeldOutResult({"a": entry(0.9, 25.0), "b": entry(1.0, 20.0)}, 1.0)
    stronger = HeldOutResult({"a": entry(1.0, 40.0), "b": entry(1.0, 40.0)}, 1.0)
    assert faster.score > better.score
    assert stronger.score > faster.score
    assert better.completion_percent == 90.0


def test_a_segment_with_no_completion_is_infinitely_slow():
    result = HeldOutResult({"a": entry(0.0, None), "b": entry(1.0, 20.0)}, 1.0)
    assert result.time_s == float("inf")
    assert result.completion_percent == 0.0


def test_early_stop_needs_the_drop_three_times_in_a_row():
    stop = EarlyStop(drop_points=30.0, patience=3)
    assert [stop.update(p) for p in (100.0, 70.0, 70.0, 70.0)] == [False, False, False, True]  # exactly 30 under counts
    stop = EarlyStop(drop_points=30.0, patience=3)
    assert [stop.update(p) for p in (100.0, 71.0, 71.0, 71.0)] == [False] * 4  # 29 under does not


def test_a_recovery_resets_the_streak():
    stop = EarlyStop(drop_points=30.0, patience=3)
    assert [stop.update(p) for p in (100.0, 50.0, 50.0, 90.0, 50.0, 50.0)] == [False] * 6


def test_summarise_groups_by_segment():
    outcomes = [Outcome("a", "segmentDone", 10.0, 600.0, {}), Outcome("a", "wall", 3.0, 40.0, {}),
                Outcome("b", "segmentDone", 20.0, 600.0, {}), Outcome("b", "segmentDone", 22.0, 600.0, {})]
    summary = summarise(outcomes)
    assert summary["a"] == {"completion": 0.5, "mean_completion_s": 10.0, "reasons": {"segmentDone": 1, "wall": 1}}
    assert summary["b"]["mean_completion_s"] == 21.0


def test_segment_names_come_from_the_mixture_or_the_single_segment():
    assert segment_names({"mode": "segment", "segmentName": "combes",
                          "mixture": [{"segmentName": "kemmel"}, {"segmentName": "combes"}]}) == ["kemmel", "combes"]
    assert segment_names({"mode": "segment", "segmentName": "kemmel"}) == ["kemmel"]
