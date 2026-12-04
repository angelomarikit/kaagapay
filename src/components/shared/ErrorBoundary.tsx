import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type Props = { children: ReactNode }
type State = { hasError: boolean; message: string }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error:', error, info.componentStack)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div className="flex min-h-screen items-center justify-center bg-surface p-6">
        <Card className="w-full max-w-md border-slate-200 shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg text-navy">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Something went wrong
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-slate-600">
            <p>This screen ran into an unexpected problem. Your saved records are safe.</p>
            {this.state.message ? (
              <p className="rounded-md bg-slate-100 p-3 text-xs text-slate-700">{this.state.message}</p>
            ) : null}
            <div className="flex gap-2">
              <Button type="button" onClick={() => window.location.reload()}>
                <RotateCw className="mr-2 h-4 w-4" />
                Reload page
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  this.setState({ hasError: false, message: '' })
                  window.location.href = '/'
                }}
              >
                Go to sign in
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }
}
