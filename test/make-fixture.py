#!/usr/bin/env python3
"""Write a plugin fixture for the emulator, dated today.

    python3 test/make-fixture.py > test/fixtures-houston.json

The emulator serves weather/location and calendar/event from this file while
PYPKJS_PLUGIN_FIXTURES points at it, and re-reads it whenever it changes.
"""
import datetime
import json
import sys
import time

now = datetime.datetime.now()


def at(hour, minute, day_offset=0):
    return int(now.replace(hour=hour, minute=minute, second=0, microsecond=0).timestamp()) + day_offset * 86400


_next_id = [0]


def event(title, start, text, all_day=False):
    n = _next_id[0]; _next_id[0] += 1
    return {"instanceId": str(n), "properties": {
        "name": {"shortText": {"text": title}},
        "starts_at": {"shortText": {"text": text}, "timestamp": {"value": start}},
        "all_day": {"boolean": {"value": all_day}},
        "calendar": {"shortText": {"text": "Home"}}}}


fixture = {
    "weather/location": [{"instanceId": "home", "properties": {
        "temperature": {"numericValue": {"value": 13, "unit": "\u00b0C"}},
        "condition": {"shortText": {"text": "Partly cloudy"}},
        "condition_code": {"longText": {"text": "partly_cloudy"}},
        "sunrise": {"timestamp": {"value": at(7, 5)}},
        "sunset": {"timestamp": {"value": at(17, 25)}}}}],
    "calendar/event": [
        # All-day events are anchored to midnight UTC of the local date, like the phone app does.
        event("Project deadline", int(datetime.datetime(now.year, now.month, now.day,
                                                       tzinfo=datetime.timezone.utc).timestamp()), "All day", True),
        event("Dentist", at(8, 45), "8:45"),
        event("Book club", at(19, 15, 1), "19:15"),
    ],
}

json.dump(fixture, sys.stdout, indent=1)
sys.stdout.write("\n")
