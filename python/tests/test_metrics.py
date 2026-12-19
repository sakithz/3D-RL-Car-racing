import io

import numpy as np

from racing_env.metrics import LOG_COLUMNS, Episodes

START = {"startS": 100.0, "lateralOffset": 1.0, "headingOffset": 0.05, "speed": 20.0}


def info(sMax=0.0, termination=None, laps=0, lapTime=0.0, speedMps=None):
    row = {"sMax": sMax, "termination": termination, "laps": laps, "lapTime": lapTime, "start": START}
    if speedMps is not None:
        row["speedMps"] = speedMps
    return row


def test_window_summary_counts_reasons_and_resets():
    episodes = Episodes(2, io.StringIO())
    action = np.array([0.1, 0.5])
    episodes.update(1, [action, action], [0.5, 0.25], [False, False], [info(), info()])
    episodes.update(2, [action, action], [0.5, -24.0], [True, True],
                    [info(300, "time-limit"), info(10, "wall")])
    summary = episodes.take_window()
    assert summary["episodes"] == 2
    assert summary["mean_progress_m"] == 155.0 and summary["max_progress_m"] == 300.0
    assert summary["mean_length"] == 2.0 and summary["laps"] == 0
    assert summary["reasons"] == {"time-limit": 1, "wall": 1}
    assert summary["mean_return"] == (1.0 + (0.25 - 24.0)) / 2
    assert episodes.take_window() is None


def test_best_episode_is_a_replay_the_debug_viewer_can_load():
    episodes = Episodes(1, io.StringIO(), car="g63")
    for step, (progress, reason) in enumerate([(50, "wall"), (400, "time-limit"), (90, "wall")], start=1):
        episodes.update(step, [np.array([step / 10, 1.0])], [0.0], [True], [info(progress, reason)])
    replay = episodes.take_best_episode()
    assert replay == {"version": 1, "car": "g63", "decisionTicks": 4, "startOptions": START,
                      "actions": [[0.2, 1.0]]}
    assert episodes.take_best_episode() is None


def test_best_lap_time_and_csv_columns():
    output = io.StringIO()
    episodes = Episodes(1, output)
    episodes.update(1, [np.zeros(2)], [0.0], [True], [info(7000, "time-limit", laps=1, lapTime=210.5)])
    episodes.update(2, [np.zeros(2)], [0.0], [True], [info(7000, "time-limit", laps=1, lapTime=200.25)])
    assert episodes.best == 200.25
    assert output.getvalue().splitlines()[0] == "step,env,return,length,progress_m,laps,best_lap_s,termination_reason"
    assert LOG_COLUMNS[:2] == ["step", "episodes"]


def test_stall_metrics_count_no_progress_episodes_that_got_going_and_their_speed():
    episodes = Episodes(4, io.StringIO())
    zero = np.zeros(2)
    episodes.update(1, [zero] * 4, [0.0] * 4, [True] * 4,
                    [info(250, "no-progress", speedMps=0.0), info(150, "no-progress", speedMps=2.0),
                     info(40, "no-progress", speedMps=1.0), info(900, "segmentDone", speedMps=30.0)])
    summary = episodes.take_window()
    assert summary["no_progress_share"] == 0.75
    assert summary["stall_share"] == 0.5  # no-progress with more than STALL_MIN_PROGRESS_M: 250 m and 150 m
    assert summary["no_progress_median_progress_m"] == 150.0
    assert summary["no_progress_mean_speed_mps"] == 1.0  # the segmentDone episode's 30 m/s is not counted


def test_stall_metrics_are_empty_without_no_progress_episodes_or_speeds():
    episodes = Episodes(2, io.StringIO())
    zero = np.zeros(2)
    episodes.update(1, [zero] * 2, [0.0] * 2, [True] * 2, [info(900, "segmentDone"), info(10, "wall")])
    summary = episodes.take_window()
    assert summary["no_progress_share"] == 0.0 and summary["stall_share"] == 0.0
    assert summary["no_progress_median_progress_m"] is None and summary["no_progress_mean_speed_mps"] is None
    episodes.update(2, [zero], [0.0], [True], [info(120, "no-progress")])  # a worker that reports no speed
    summary = episodes.take_window()
    assert summary["no_progress_share"] == 1.0 and summary["no_progress_mean_speed_mps"] is None


def test_log_columns_end_with_the_stall_metrics():
    assert LOG_COLUMNS[-5:] == ["no_progress_share", "stall_share", "no_progress_median_progress_m",
                                "no_progress_mean_speed_mps", "no_progress_mean_throttle_brake"]


def test_the_throttle_brake_at_a_no_progress_ending_is_the_last_decisions_action():
    episodes = Episodes(2, io.StringIO())
    episodes.update(1, [np.array([0.0, 0.5]), np.array([0.0, 0.5])], [0.0, 0.0], [False, False], [info(), info()])
    episodes.update(2, [np.array([0.0, -0.9]), np.array([0.0, -0.7])], [0.0, 0.0], [True, True],
                    [info(120, "no-progress"), info(900, "segmentDone")])
    summary = episodes.take_window()
    assert summary["no_progress_mean_throttle_brake"] == -0.9
    episodes.update(3, [np.zeros(2)], [0.0], [True], [info(10, "wall")])
    assert episodes.take_window()["no_progress_mean_throttle_brake"] is None
