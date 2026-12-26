# Air Canvas AR

Draw in the air using your webcam and hand gestures, then watch your strokes turn into 2D physics objects that fall, bounce, and interact with your head, arms, and hands — running completely in your browser.

---

## Bug Fix Log

### Broken / Stair-Stepped Falling Drawings (`compound` part rotation bug)

#### What the bug looked like
Whenever you drew a curve or angled line and let it drop into the physics world, the line looked **shattered into staircase pieces, floating bars, and separate dots** as soon as it tilted or bounced — even though it was supposed to stay one solid connected shape.

#### Why it actually happened (in simple words)
1. When you draw an open stroke, we build it out of small **rectangle bars** and **round joint circles** glued together into one combined `matter-js` **compound body**.
2. During physics steps (`Matter.Engine.update`), `matter-js` updates the outer body's total `angle` and rotates every sub-part's center `(x, y)` and corner points (`vertices`).
3. **The catch:** `matter-js` does **not** update each rectangle's own `part.angle` property during simulation steps — `part.angle` stays frozen at the angle it had when you first drew it.
4. Our canvas snapshot helper (`toRenderSnapshot` in `frontend/src/stagePhysics.ts`) was reading `part.body.angle`. So as a drawn stroke tilted while falling, all the bars moved to their new rotated spots while staying drawn at their old flat/unrotated angles — creating a broken staircase gap at every joint.

#### How we actually fixed it
- Added a small helper `getCompoundPartWorldAngle()` in `frontend/src/stagePhysics.ts` used by `toRenderSnapshot()`.
- Instead of trusting the frozen `part.body.angle`, it reads the **first two live corner points (`vertices[0]` and `vertices[1]`)** of each rectangle sub-part (which `matter-js` *does* rotate properly on every step) and calculates the true angle using `Math.atan2(v1.y - v0.y, v1.x - v0.x)`.
- Added a regression test in `frontend/src/strokePhysicsBody.test.ts` that tilts a falling L-shaped stroke off a ball and checks that every bar's rendered angle rotates along with the body and stays glued to the corner joint cap (`< 0.5 px` gap).
