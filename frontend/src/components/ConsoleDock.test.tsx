import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useConsoleStore } from "../state/console";
import { ConsoleDock } from "./ConsoleDock";

beforeEach(() => {
  useConsoleStore.setState({
    entries: [],
    verbose: false,
    follow: true,
  });
});

describe("ConsoleDock", () => {
  it("shows visible entries and hides debug until verbose", () => {
    useConsoleStore.getState().addText("hello", "info", "UI");
    useConsoleStore.getState().addText("trace", "debug", "XMLA");
    render(<ConsoleDock />);

    fireEvent.click(screen.getByRole("button", { name: /^Console log/i }));
    const log = screen.getByRole("log");
    expect(within(log).getByText("hello")).toBeInTheDocument();
    expect(within(log).queryByText("trace")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Verbose"));
    expect(within(log).getByText("trace")).toBeInTheDocument();
  });

  it("clears entries", () => {
    useConsoleStore.getState().addText("hello", "info", "UI");
    render(<ConsoleDock />);
    fireEvent.click(screen.getByRole("button", { name: /^Console log/i }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("hello")).not.toBeInTheDocument();
  });
});
