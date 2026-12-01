import pytest

from backend import jobs


@pytest.fixture(autouse=True)
def no_refetch_wait(monkeypatch):
    """The second pass for missing cutouts waits 5 s in production (task C-12); not in tests."""
    monkeypatch.setattr(jobs, "REFETCH_WAIT_S", 0.0)


@pytest.fixture(autouse=True)
def no_live_gaia(monkeypatch):
    """The live measurement looks up a Gaia parallax over the network (task C-15); tests that do not
    test that get "no parallax" at once. test_live_parallax.py sets its own lookups."""
    monkeypatch.setattr(jobs.MeasureJobs, "parallax_lookup", staticmethod(lambda ra, dec, mjd: (0.0, None)))
