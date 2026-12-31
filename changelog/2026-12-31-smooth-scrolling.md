# Page scrolls play smoothly

When a guide moved down a page, the picture could stand still for a frame and then jump, about five times a second. FFmpeg was reading the browser's pictures at 25 a second, which shifted their times. It now reads them at 60, the rate the browser paints at.

Videos you already made keep the old motion. Film a beat again and rebuild to smooth it.
