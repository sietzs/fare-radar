"""Run: python test_core.py"""
import os
from datetime import datetime, timedelta

os.environ["DB_PATH"] = ":memory:"
import app  # noqa: E402
import providers  # noqa: E402

W = {"dep_from": "08:00", "dep_to": "12:00", "arr_from": "22:00", "arr_to": "02:00", "airlines": "7C,LJ",
     "price_min": 100_000, "price_max": 200_000, "last_alert_price": None, "last_alert_at": None}
F = lambda code, dep, arr, price: {"airline_code": code, "dep": dep, "arr": arr, "price": price}

# overnight window wraps midnight
assert app.in_window("23:30", "22:00", "02:00") and app.in_window("01:00", "22:00", "02:00")
assert not app.in_window("12:00", "22:00", "02:00")

got = app.filter_flights(W, [F("7C", "09:00", "23:00", 150_000), F("KE", "09:00", "23:00", 90_000),
                             F("LJ", "13:00", "23:00", 80_000), F("LJ", "10:00", "01:30", 120_000)])
assert [f["price"] for f in got] == [120_000, 150_000], got
assert len(app.filter_flights({**W, "airlines": ""}, [F("KE", "09:00", "23:00", 1)])) == 1  # 상관없음

now = datetime(2027, 1, 1, 12)
assert app.should_alert(W, 150_000, now)
assert not app.should_alert(W, 250_000, now) and not app.should_alert(W, 90_000, now)
seen = {**W, "last_alert_price": 150_000, "last_alert_at": now.isoformat()}
assert not app.should_alert(seen, 150_000, now + timedelta(hours=1))   # no spam
assert app.should_alert(seen, 140_000, now + timedelta(hours=1))       # cheaper -> alert again
assert app.should_alert(seen, 150_000, now + timedelta(hours=25))      # daily reminder

# Partners API shape -> flights
res = {"itineraries": {"i": {"legIds": ["a", "b"], "pricingOptions": [
          {"price": {"amount": "250000000", "unit": "PRICE_UNIT_MILLI"}, "items": [{"deepLink": "x"}]},
          {"price": {"amount": "199000000", "unit": "PRICE_UNIT_MILLI"}, "items": [{"deepLink": "y"}]}]}},
       "legs": {"a": {"departureDateTime": {"hour": 9, "minute": 5}, "arrivalDateTime": {"hour": 11, "minute": 30},
                      "marketingCarrierIds": ["c"]},
                "b": {"departureDateTime": {"hour": 18, "minute": 0}, "arrivalDateTime": {"hour": 20, "minute": 10}}},
       "carriers": {"c": {"name": "제주항공", "iata": "7C"}}}
assert providers.parse_results(res) == [{"price": 199000, "airline": "제주항공", "airline_code": "7C", "dep": "09:05",
                                         "arr": "11:30", "ret_dep": "18:00", "ret_arr": "20:10", "link": "y"}]

w = {"origin": "ICN", "destination": "NRT", "depart_date": "2027-01-15", "return_date": None}
assert providers.search_demo(w, now) == providers.search_demo(w, now)
assert providers.skyscanner_link("ICN", "NRT", "2027-01-15", "2027-01-20").endswith("icn/nrt/270115/270120/?adultsv2=1&cabinclass=economy")
# Google Flights ds:1 payload -> flights (sold-out rows skipped, omitted zero time parts restored)
row = lambda code, dep, arr, price: [[code, ["항공"], [[]], "ICN", [2027, 1, 15], dep, "NRT", [2027, 1, 15], arr],
                                     [[None, price]] if price else [[None]]]
payload = [None, None, [[row("ZE", [16, 25], [19], 186118)]], [[row("KE", [None, 5], [8, 30], None), row("7C", [9], [11, 40], 200000)]]]
html = '<script class="ds:1" nonce="x">AF_initDataCallback({key: "ds:1", hash: "1", data:' + __import__("json").dumps(payload) + ', sideChannel: {}});</script>'
got = providers.parse_google(html)
assert [(f["airline_code"], f["dep"], f["arr"], f["price"]) for f in got] == [
    ("ZE", "16:25", "19:00", 186118), ("KE", "00:05", "08:30", None), ("7C", "09:00", "11:40", 200000)], got
# priceless flights are kept but sorted last
assert [f["price"] for f in app.filter_flights({**W, "airlines": "", "dep_from": "00:00", "dep_to": "23:59", "arr_from": "00:00", "arr_to": "23:59"},
        [F("RF", "13:55", "15:40", None), F("KE", "10:00", "18:55", 840700)])] == [840700, None]
print("ok")
