import { describe, expect, it } from 'vitest';
import { installGuide } from '../install';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const WEBKIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const BLINK = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K)';

describe('installGuide', () => {
  it.each([
    ['Safari on iPhone', `${IPHONE} ${WEBKIT} Version/26.0 Mobile/15E148 Safari/604.1`, 5, 'ios'],
    ['Chrome on iPhone', `${IPHONE} ${WEBKIT} CriOS/140.0 Mobile/15E148 Safari/604.1`, 5, 'ios'],
    ['Safari on iPad', `${MAC} ${WEBKIT} Version/18.0 Safari/605.1.15`, 5, 'ios'],
    ['an iPhone in-app browser', `${IPHONE} ${WEBKIT} Mobile/15E148 Instagram 300.0`, 5, null],
    [
      'the Google app on iPhone',
      `${IPHONE} ${WEBKIT} GSA/380.0 Mobile/15E148 Safari/604.1`,
      5,
      null,
    ],
    ['Safari 17 on a Mac', `${MAC} ${WEBKIT} Version/17.0 Safari/605.1.15`, 0, 'mac-safari'],
    ['Safari 16 on a Mac', `${MAC} ${WEBKIT} Version/16.6 Safari/605.1.15`, 0, null],
    [
      'Chrome on Android',
      `${ANDROID} ${BLINK} Chrome/140.0.0.0 Mobile Safari/537.36`,
      5,
      'android',
    ],
    [
      'Firefox on Android',
      'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0',
      5,
      'android',
    ],
    [
      'an Android in-app browser',
      `Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) ${BLINK} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`,
      5,
      null,
    ],
    ['desktop Chrome', `${MAC} ${BLINK} Chrome/140.0.0.0 Safari/537.36`, 0, null],
    ['desktop Edge', `${MAC} ${BLINK} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, 0, null],
    [
      'desktop Firefox',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
      0,
      null,
    ],
  ])('for %s', (_browser, userAgent, maxTouchPoints, guide) => {
    expect(installGuide({ userAgent, maxTouchPoints })).toBe(guide);
  });
});
