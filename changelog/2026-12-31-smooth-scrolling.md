# Page scrolls play smoothly

When a guide moved down a page, the picture could stand still for a frame and then jump, about five times a second. FFmpeg was reading the browser's pictures at 25 a second, which shifted their times. It now reads them at 60, the rate the browser paints at.

Videos you already made keep the old motion. Film a beat again and rebuild to smooth it.

`capture-spark` also played a moving page at about half speed, because it held every picture for at least one video frame. It now keeps the page's own timing.

Filming now needs FFmpeg 5 or newer. The Ubuntu 24.04 and Homebrew packages already are.
