import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center">
          <span className="material-symbols-outlined mb-4 text-5xl text-slate-300" aria-hidden="true">error</span>
          <h2 className="mb-2 text-lg font-bold text-slate-700">This page hit an unexpected error</h2>
          <p className="mb-6 max-w-md text-sm leading-6 text-slate-500">
            Refresh the page or try again. If this keeps happening, create a support ticket so the team can investigate.
          </p>
          <details className="mb-6 max-w-md rounded-xl bg-slate-50 px-4 py-3 text-left text-xs text-slate-500">
            <summary className="cursor-pointer font-semibold text-slate-600">Technical details</summary>
            <p className="mt-2 break-words font-mono">{this.state.error.message}</p>
          </details>
          <button
            onClick={() => this.setState({ error: null })}
            className="app-button"
          >
            Reload Section
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
