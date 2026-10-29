import { Component, type ReactNode } from "react";

/** Keeps one broken view from taking the whole playground down. */
export class Boundary extends Component<{ children: ReactNode; name: string }, { error?: Error }> {
    state: { error?: Error } = {};
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    componentDidCatch(error: Error) {
        console.error(`[${this.props.name}]`, error.stack ?? error.message);
    }
    render() {
        if (this.state.error) return <pre className="tip static">{this.props.name}: {this.state.error.message}</pre>;
        return this.props.children;
    }
}
