"""Task C-15 (issue #103, part 2): the live /api/measure takes the yearly parallax swing out of the
motion fit with the Gaia DR3 parallax, chosen by the same rule as the static files; when Gaia is
down, slow or has no source, the measurement comes back exactly as before (straight line)."""
import copy
import json
import time
from pathlib import Path

import pytest

from backend import jobs

REPO = Path(__file__).resolve().parents[2]
BARNARD_GAIA = dict(cat="gaia_dr3", id="4472832130942575872", ra=269.4485025, dec=4.7394201, epoch=2016.0,
                    pm_ra=-0.80155, pm_dec=10.36239, mag=8.194, mag_band="G", parallax=0.54698)


def result_with_epochs():
    """A measurement shaped like data.motion.measure_shift_from_files (4 visits, straight-line fit)."""
    epochs = [dict(epoch=i, mjd=m, n=15, ra=269.4464, dec=4.7666, dra_arcsec=d, ddec_arcsec=n,
                   err_ra=0.3, err_dec=0.1, err_arcsec=0.2)
              for i, (m, d, n) in enumerate([(60918.0, 0.0, 0.0), (60949.0, -0.4, 0.9), (61110.0, -1.0, 5.5), (61280.0, -2.8, 10.2)])]
    from data import motion
    out = dict(ra=269.4464, dec=4.7666, band="D1", epochs=epochs, motion=None, saturated=True,
               frames=[dict(mjd=e["mjd"], ok=True) for e in epochs], n_frames=60, n_used=60)
    motion.apply_parallax(out, 0.0, None)  # the straight-line fit the live path had before C-15
    return out


def test_found_source_refits_with_its_parallax():
    before = result_with_epochs()
    asked = []

    def lookup(ra, dec, mjd):
        asked.append((ra, dec, round(mjd, 1)))
        return 0.54698, "Gaia DR3 4472832130942575872"
    after = jobs.with_parallax(before, 269.4464, 4.7666, lookup)
    # looked up at the measured source position (all epochs at 269.4464, 4.7666 here)
    assert asked == [(pytest.approx(269.4464), pytest.approx(4.7666), round(sum(f["mjd"] for f in before["frames"]) / 4, 1))]
    m = after["motion"]
    assert m["parallax_arcsec"] == pytest.approx(0.54698) and m["parallax_source"] == "Gaia DR3 4472832130942575872"
    assert m["no_parallax"]["pm_ra"] == before["motion"]["pm_ra"]           # the straight line is kept alongside
    assert before["motion"]["parallax_arcsec"] == 0                           # the input was not changed in place
    assert set(after) == set(before)                                           # same answer format


@pytest.mark.parametrize("lookup", [
    lambda ra, dec, mjd: (_ for _ in ()).throw(ConnectionError("IRSA TAP 503")),
    lambda ra, dec, mjd: (0.0, None),                                          # no Gaia source there
    lambda ra, dec, mjd: (-0.2, "Gaia DR3 1"),                                 # a negative parallax is not used
])
def test_no_parallax_leaves_the_measurement_as_it_was(lookup):
    before = result_with_epochs()
    after = jobs.with_parallax(before, 269.4464, 4.7666, lookup)
    assert after == before


def test_slow_gaia_is_cut_off(monkeypatch):
    monkeypatch.setattr(jobs, "PARALLAX_TIMEOUT_S", 0.2)
    before = result_with_epochs()
    t = time.time()

    def slow(ra, dec, mjd):
        time.sleep(2)
        return 0.5, "Gaia DR3 1"
    after = jobs.with_parallax(before, 269.4464, 4.7666, slow)
    assert time.time() - t < 1.5 and after == before


# --- added 2026-11-15 22:00 (role A, with the team lead's go-ahead): the saved catalogue of the example
# object answers when the Gaia lookup through IRSA does not. Nothing above this line was changed.

def at_barnard():
    """result_with_epochs() with the visits where Barnard's Star really was measured (the committed
    data/cubes/barnard/D5/measure.json), so the saved catalogue's 3" rule has something to match."""
    static = json.loads((REPO / "data" / "cubes" / "barnard" / "D5" / "measure.json").read_text(encoding="utf-8"))
    out = dict(ra=269.45208, dec=4.69336, band="D5", epochs=copy.deepcopy(static["epochs"]), motion=None,
               saturated=False, frames=[dict(mjd=e["mjd"], ok=True) for e in static["epochs"] for _ in range(e["n"])])
    from data import motion
    motion.apply_parallax(out, 0.0, None)
    return out, static


@pytest.mark.parametrize("lookup", [
    lambda ra, dec, mjd: (_ for _ in ()).throw(ConnectionError("IRSA TAP 502")),
    lambda ra, dec, mjd: (0.0, None),
])
def test_saved_catalogue_answers_when_gaia_does_not(lookup):
    before, static = at_barnard()
    after = jobs.with_parallax(before, 269.45208, 4.69336, lookup, saved_object="barnard")
    m = after["motion"]
    assert m["parallax_arcsec"] == pytest.approx(0.54698) and m["parallax_source"] == "Gaia DR3 4472832130942575872"
    assert m["no_parallax"]["pm_ra"] == before["motion"]["pm_ra"]
    assert set(after) == set(before)
    # the same visits, the same parallax, the same fit: the static file's own numbers
    assert m["pm_ra"] == pytest.approx(static["motion"]["pm_ra"], abs=1e-3)
    assert m["pm_dec"] == pytest.approx(static["motion"]["pm_dec"], abs=1e-3)


def test_live_gaia_is_preferred_over_the_saved_catalogue():
    before, _ = at_barnard()
    after = jobs.with_parallax(before, 269.45208, 4.69336, lambda ra, dec, mjd: (0.5, "Gaia DR3 live"), saved_object="barnard")
    assert after["motion"]["parallax_source"] == "Gaia DR3 live"


@pytest.mark.parametrize("obj", [None, "wise0855", "no_such_object"])
def test_saved_catalogue_without_a_parallax_changes_nothing(obj):
    """No example object, one that Gaia does not have (WISE 0855), or an unknown name: as before."""
    before, _ = at_barnard() if obj != "wise0855" else (result_with_epochs(), None)
    if obj == "wise0855":  # a source measured at WISE 0855's place
        for e in before["epochs"]:
            e["ra"], e["dec"] = 133.7594, -7.24193
    after = jobs.with_parallax(before, 1.0, 2.0, lambda ra, dec, mjd: (0.0, None), saved_object=obj)
    assert after == before


def test_another_star_near_the_example_gets_no_parallax():
    """Barnard's saved catalogue is asked, but the measured source is 60" away from the star: the 3" rule says no."""
    before, _ = at_barnard()
    for e in before["epochs"]:
        e["dec"] += 60 / 3600
    after = jobs.with_parallax(before, 269.45208, 4.71, lambda ra, dec, mjd: (0.0, None), saved_object="barnard")
    assert after == before


def test_measure_job_passes_the_example_object_of_the_saved_list(tmp_path, monkeypatch):
    """/api/measure with IRSA's search down, served from the saved list: with_parallax is told which
    example object the list belongs to."""
    from fastapi.testclient import TestClient
    from backend import irsa
    from backend.app import create_app
    from backend.limits import Limiter
    from backend.tests.test_cube_api import fake_builder
    from backend.tests.test_measure_api import fake_measurer
    from backend.tests.test_saved_listing import WISE, poll, tap_down_then_cutouts, tiny_listing
    seen, real = [], jobs.with_parallax

    def spy(result, ra, dec, lookup, saved_object=None):
        seen.append(saved_object)
        return real(result, ra, dec, lookup, saved_object=saved_object)
    monkeypatch.setattr(jobs, "with_parallax", spy)
    fake = tap_down_then_cutouts()
    client = irsa.IrsaClient(tmp_path / "cache", session_factory=fake.factory, sleep=lambda s: None, listing=tiny_listing)
    http = TestClient(create_app(client=client, cubes_dir=tmp_path / "cubes", builder=fake_builder,
                                 measurer=fake_measurer, limiter=Limiter(10, 100), catalog_fetch=None))
    http.get("/api/measure", params=WISE)
    r = poll(http, "/api/measure", WISE)
    assert r.status_code == 200 and seen == ["wise0855"]


def test_no_motion_no_lookup():
    asked = []
    out = dict(epochs=[], motion=None, frames=[])
    assert jobs.with_parallax(out, 1.0, 2.0, lambda *a: asked.append(a) or (0.5, "x")) is out and asked == []


def test_live_rule_is_the_static_rule():
    """parallax_near on a catalogue list == target_parallax on the same object's catalog.json."""
    from data import measure_static
    for obj_dir in sorted((REPO / "data" / "cubes").iterdir()):
        cat = obj_dir / "catalog.json"
        if not cat.exists():
            continue
        sources = json.loads(cat.read_text(encoding="utf-8"))["sources"]
        centre = json.loads(next(obj_dir.glob("D*/cube.json")).read_text(encoding="utf-8"))["center"]
        for mjd in (60900.0, 61100.0, 61290.0):
            assert measure_static.parallax_near(sources, centre["ra"], centre["dec"], mjd) == \
                measure_static.target_parallax(obj_dir, centre["ra"], centre["dec"], mjd), obj_dir.name
    # Barnard's Star where it is at MJD 61100 (the static cube centre): Gaia's 2016 position moved by its motion
    assert measure_static.parallax_near([BARNARD_GAIA], 269.4462864, 4.7680655, 61100.0)[1] == "Gaia DR3 4472832130942575872"


def test_gaia_near_is_one_gaia_query():
    from data import catalog
    queries = []

    def fetch(q):
        queries.append(q)
        return "source_id,ra,dec,ref_epoch,pmra,pmdec,parallax,phot_g_mean_mag\n4472832130942575872,269.4485025,4.7394201,2016.0,-801.55,10362.39,546.98,8.194\n"
    out = catalog.gaia_near(269.4464, 4.7666, 150.0, fetch=fetch)
    assert len(queries) == 1 and "gaia_dr3_source" in queries[0]
    assert out[0]["parallax"] == pytest.approx(0.54698) and out[0]["pm_dec"] == pytest.approx(10.36239)


CUTOUTS = REPO / "backend" / ".cache" / "cutouts"


@pytest.mark.skipif(len(list(CUTOUTS.glob("level2_*D1*.fits"))) < 40, reason="needs the locally cached Barnard D1 cutouts")
def test_real_barnard_d1_matches_the_static_file():
    """60 real DR1 cutouts of Barnard's Star (cached by an earlier live run): the live path with the Gaia
    parallax gives what the static data/cubes/barnard/D1/measure.json says (A-14), with and without it.
    (In D1 the parallax barely matters, -1.37 -> -1.5 +- 1.4"/yr; in D5 it is -2.83 -> -0.78, A-14.)"""
    from astropy.io import fits
    from astropy.wcs import WCS
    from data import photometry
    files = []
    for p in sorted(CUTOUTS.glob("level2_*D1*.fits")):  # the cache holds two sets: keep the one centred here
        with fits.open(p) as h:
            w, (ny, nx) = WCS(h["IMAGE"].header), h["IMAGE"].data.shape
            c_ra, c_dec = w.pixel_to_world_values((nx - 1) / 2, (ny - 1) / 2)
        if abs(c_ra - 269.4464) * 3600 < 10 and abs(c_dec - 4.7666) * 3600 < 10:
            files.append(p)
    assert len(files) >= 40
    raw = photometry.measure_from_files(files, 269.4464, 4.7666, "D1")
    fixed = jobs.with_parallax(raw, 269.4464, 4.7666, lambda ra, dec, mjd: (0.54698, "Gaia DR3 4472832130942575872"))
    static = json.loads((REPO / "data" / "cubes" / "barnard" / "D1" / "measure.json").read_text(encoding="utf-8"))["motion"]
    print("live no parallax", raw["motion"]["pm_ra"], "with", fixed["motion"]["pm_ra"],
          "| static no parallax", static["no_parallax"]["pm_ra"], "with", static["pm_ra"])
    assert fixed["motion"]["parallax_source"] == static["parallax_source"]
    assert fixed["motion"]["pm_ra"] == pytest.approx(static["pm_ra"], abs=0.2)
    assert fixed["motion"]["pm_dec"] == pytest.approx(static["pm_dec"], abs=0.2)
    assert raw["motion"]["pm_ra"] == pytest.approx(static["no_parallax"]["pm_ra"], abs=0.2)
