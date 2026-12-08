import { useId } from 'react';

// client/public/icon.svg off its tile, without the bubbles and ticks: they draw under half a pixel at rail size.
const RING =
  'M494 244C461 180 399 138 325 138C216 138 130 225 130 334C130 440 212 524 318 524C360 524 399 508 429 480C399 498 365 507 330 507C235 507 160 430 160 335C160 239 238 163 333 163C398 163 458 193 494 244Z';
const RING_BASE =
  'M160 335C145 419 217 518 324 519C366 519 403 504 429 480C399 498 365 507 330 507C235 507 160 430 160 335Z';
const RING_CREMA =
  'M173 400C195 467 253 513 329 513C370 513 403 502 429 480C399 498 365 507 330 507C254 507 199 462 173 400Z';
const STREAM =
  'M198 250C231 204 277 177 331 177C386 177 439 202 469 239C484 267 478 306 461 339C459 303 444 269 420 244C391 214 352 198 311 198C266 198 228 217 198 250Z';
const STREAM_CREMA =
  'M198 250C231 204 277 177 331 177C386 177 439 202 469 239C480 261 476 289 466 311C464 275 444 246 411 225C380 205 347 190 310 190C266 190 228 214 198 250Z';
const DROP =
  'M492 264C491 302 483 327 466 355C452 378 443 393 443 410C443 436 462 456 488 456C515 456 534 434 534 405C534 364 516 306 492 264Z';
const DROP_CREMA =
  'M492 264C491 302 483 327 466 355C452 378 443 393 443 410C443 436 462 456 488 456C477 451 466 441 464 426C461 405 474 383 482 362C496 326 499 294 492 264Z';
const DROP_GLINT =
  'M469 383C462 396 457 410 461 421C463 428 469 427 469 421C466 408 469 396 473 386C475 380 472 378 469 383Z';

const VIEW = '122 121 421 421';

// Decorative; the wordmark carries the name. Two drawings, since moving a shape inside an SVG relays it out every frame.
export default function BrandRing() {
  const id = useId();
  const clip = (name: string) => `${id}-${name}`;
  return (
    <>
      <svg className="brand-ring ring-round" viewBox={VIEW} aria-hidden="true">
        <defs>
          <clipPath id={clip('ring')}>
            <path d={RING} />
          </clipPath>
          <clipPath id={clip('stream')}>
            <path d={STREAM} />
          </clipPath>
        </defs>
        <path className="ring-ink" d={RING} />
        <g clipPath={`url(#${clip('ring')})`}>
          <path className="ring-caramel" d={RING_BASE} />
          <path className="ring-crema" d={RING_CREMA} />
        </g>
        <path className="ring-caramel" d={STREAM} />
        <g clipPath={`url(#${clip('stream')})`}>
          <path className="ring-crema" d={STREAM_CREMA} />
        </g>
      </svg>
      <svg className="brand-ring ring-drop" viewBox={VIEW} aria-hidden="true">
        <defs>
          <clipPath id={clip('drop')}>
            <path d={DROP} />
          </clipPath>
        </defs>
        <path className="ring-caramel" d={DROP} />
        <g clipPath={`url(#${clip('drop')})`}>
          <path className="ring-crema" d={DROP_CREMA} />
          <path className="ring-glint" d={DROP_GLINT} />
        </g>
      </svg>
    </>
  );
}
