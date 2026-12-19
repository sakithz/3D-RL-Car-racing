import pytest

from racing_env.evaluation_config import EVALUATION, EvaluationConfig


def test_the_seed_lists_do_not_overlap():
    seeds = [*EVALUATION.training_seeds, *EVALUATION.held_out_seeds, *EVALUATION.final_test_seeds,
             *EVALUATION.lap_test_seeds]
    assert len(seeds) == len(set(seeds))


def test_a_shared_seed_is_refused():
    with pytest.raises(ValueError):
        EvaluationConfig(held_out_seeds=(42,))


def test_the_final_test_seed_is_the_one_all_earlier_numbers_used():
    assert EVALUATION.final_test_seeds == (20261219,)
    assert EVALUATION.final_test_episodes == 50
