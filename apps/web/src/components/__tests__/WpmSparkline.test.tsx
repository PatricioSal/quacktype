import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { WpmBucket } from "@typing-game/shared";
import { WpmSparkline } from "../WpmSparkline";

function assertAllSvgCoordsFinite(container: HTMLElement) {
  const svg = container.querySelector("svg");
  expect(svg).not.toBeNull();

  const elements = svg!.querySelectorAll("path, polyline, polygon, circle, rect, line");
  for (const el of elements) {
    for (const attr of ["d", "points", "cx", "cy", "x", "y", "x1", "y1", "x2", "y2"]) {
      const val = el.getAttribute(attr);
      if (val !== null) {
        expect(val, `Attribute ${attr} on <${el.tagName}> must not contain NaN`).not.toMatch(/NaN/i);
        expect(val, `Attribute ${attr} on <${el.tagName}> must not contain Infinity`).not.toMatch(/Infinity/i);
      }
    }
  }
}

describe("WpmSparkline", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a valid SVG with zero NaN or Infinity coordinates for an empty bucket array", () => {
    const { container } = render(<WpmSparkline buckets={[]} />);

    const svg = screen.getByRole("img", { name: /wpm/i });
    expect(svg).toBeInTheDocument();
    assertAllSvgCoordsFinite(container);
    expect(screen.queryAllByTestId("sparkline-error-dot")).toHaveLength(0);
  });

  it("renders a valid SVG with zero NaN or Infinity coordinates for a single bucket", () => {
    const buckets: WpmBucket[] = [{ second: 1, wpmTenths: 800, errors: 0 }];
    const { container } = render(<WpmSparkline buckets={buckets} />);

    const svg = screen.getByRole("img", { name: /80\.0 wpm/i });
    expect(svg).toBeInTheDocument();
    assertAllSvgCoordsFinite(container);
    expect(screen.getByTestId("sparkline-line")).toHaveAttribute("d", expect.stringMatching(/^M\s/));
    expect(screen.getByTestId("sparkline-area")).toHaveAttribute("d", expect.stringMatching(/Z$/));
    expect(screen.queryAllByTestId("sparkline-error-dot")).toHaveLength(0);
  });

  it("renders a valid SVG with zero NaN or Infinity coordinates when all buckets have 0 WPM", () => {
    const buckets: WpmBucket[] = [
      { second: 1, wpmTenths: 0, errors: 0 },
      { second: 2, wpmTenths: 0, errors: 0 },
    ];
    const { container } = render(<WpmSparkline buckets={buckets} />);

    const svg = screen.getByRole("img", { name: /0\.0 wpm/i });
    expect(svg).toBeInTheDocument();
    assertAllSvgCoordsFinite(container);
    expect(screen.queryAllByTestId("sparkline-error-dot")).toHaveLength(0);
  });

  it("renders error marker dots on seconds with errors > 0 and updates hover/focus readout", () => {
    const buckets: WpmBucket[] = [
      { second: 1, wpmTenths: 720, errors: 0 },
      { second: 2, wpmTenths: 845, errors: 2 },
      { second: 3, wpmTenths: 910, errors: 0 },
      { second: 4, wpmTenths: 880, errors: 1 },
    ];
    const { container } = render(<WpmSparkline buckets={buckets} />);

    assertAllSvgCoordsFinite(container);

    const errorDots = screen.getAllByTestId("sparkline-error-dot");
    expect(errorDots).toHaveLength(2);

    const svg = screen.getByRole("img", { name: /4 seconds.*91\.0 wpm/i });
    expect(svg).toBeInTheDocument();

    // Hovering or focusing a bucket point shows that second's readout.
    const pointTwo = screen.getByTestId("sparkline-point-2");
    fireEvent.mouseEnter(pointTwo);
    expect(screen.getByTestId("sparkline-readout")).toHaveTextContent(/2s.*84\.5 WPM.*2 errors/i);

    fireEvent.mouseLeave(pointTwo);
    const pointThree = screen.getByTestId("sparkline-point-3");
    fireEvent.focus(pointThree);
    expect(screen.getByTestId("sparkline-readout")).toHaveTextContent(/3s.*91\.0 WPM/i);
  });
});
