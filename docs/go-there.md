# Go there: design notes

This is the control scheme this repo exists for. It began as one of five ways to fly in [Vrspacegame](https://github.com/relu-ai/Vrspacegame). In the headset it worked best of the five, but it made a different game: you command a ship, you do not fly it. So it gets its own home.

## What it feels like

The ship floats in front of you, about arm's length away. You squeeze, pull your hand away from where you squeezed, and a marker moves out from the ship with it. Let go and the ship works out how to get there.

You spend your attention on where to be and when, not on holding a course.

## The controls

| Action | Result |
|---|---|
| Squeeze the right trigger | Starts an order. Where your hand is now counts as the ship |
| Pull your hand | Moves the marker. It copies the direction, and the distance grows faster than your hand moves, so a short pull is a short hop and a full reach crosses the field |
| Let go | Sends the order |
| Squeeze lightly | The ship goes quietly: gentle throttle, about 3.6 km/s of play at most |
| Squeeze fully at any point while placing | The ship goes fast: the marker turns a paler orange and the controller ticks |
| Squeeze without pulling, or pull the left trigger | Calls the order off. The left trigger also brakes |
| Hold a new order while one is under way | The ship keeps going until you let go of the new one |
| Right thumbstick, or both grips | Turns the view. Nothing else ever does |
| X | One scan pulse |

The exact sum for distance is in `goThere()` in `src/main.js`: 320 units for each metre of pull, times `1 + 6 x metres`. A unit is 250 m, so a 10 cm pull is about 13 km and a 30 cm pull about 67 km.

## What you see

- **The marker** always faces you, so it never turns edge-on and disappears.
- **A line down from it** to a small ring on the ship's own level. Judging depth in empty space is hard, even in VR, and this gives your eye something to compare.
- **A dashed line** from the ship to the marker.
- **A faint outline** while you place it: how far that speed will be heard. It bulges behind the exhaust and shrinks ahead of it.

## How the ship gets there

`src/autopilot.js` decides every frame. It knows only what is in front of it.

1. Check 33 directions: straight at the marker, and rings around it out to about 85 degrees.
2. Score each on how far it is clear of rocks, how far it bends away from the marker, and whether it agrees with the last choice. That last part stops it dithering between two ways round a rock.
3. Pick a speed it can still stop from.
4. Compare that with how it is really moving. If the difference is mostly "slow down", use the brakes, which are silent. Otherwise turn and burn, up to the throttle for quiet or fast.
5. Within 750 m and nearly stopped, the order is finished.

In simulation it reached 120 of 120 random places 15 to 55 km away without touching a rock, 60 going quietly and 60 going fast.

**It does not know about the hunter.** It will fly you straight past one. That is on purpose: the choice of route is the game.

## Why it works

- **Grab, pull, release is one movement.** Brass Tactics went through laser pointers, cones and gaze before settling on the same thing for ordering units about in VR.
- **Your hand is free most of the time.** Nothing has to be held still, so there is no wrist strain and no drift.
- **The view never moves on its own.** In the original scheme, thrusting turned the view, which moved your aim, which turned the ship.
- **It suits heavy ships.** A delay between order and arrival feels like mass, not lag.

## Why it is a different game

- Skill moves from handling to planning. Dodging by reflex nearly disappears.
- Waiting becomes the main activity, so what you watch while you wait has to be interesting.
- One ship is not enough to keep your hands busy.

## Where it could go

Ideas, none of them built:

- **Several ships.** Squeeze near a ship to give it an order. A decoy that burns loudly while another creeps is the obvious first pair.
- **Chained orders.** Pull on from the last marker to add a leg, with a hold or a scan at each.
- **Orders other than "go":** wait for my signal, stay behind this rock from that hunter, drift past cold, scan on arrival.
- **Show the hunter's picture.** Draw where it was last heard and how unsure it must be, from what you could fairly know.
- **Slow time while you place an order.** Flotilla alternated 30 seconds of planning and 30 of watching. A partial slowdown might keep the pressure on.
- **Snap to cover.** Let the marker stick to the shadowed side of a rock.

## Known gaps

- It plans one step ahead. A deep pocket in a dense cluster could trap it, though that never happened in testing.
- Moving rocks are treated as if they stood still.
- The outline for how far you are heard is larger than the display for anything but a gentle order.
- Tested on an emulated headset and by one person on a Quest 3.
