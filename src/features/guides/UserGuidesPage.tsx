import { BookOpen, Download, ExternalLink, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/shared/PageHeader'
import { useAuth } from '@/features/auth/AuthProvider'

const GUIDE_PDF_URL = '/guides/KAAGAPAY_User_Guide.pdf'
const GUIDE_DOWNLOAD_NAME = 'KAAGAPAY_User_Guide.pdf'

const QUICK_TOPICS = [
  {
    title: 'Roles & Daily Routine',
    summary: 'What each role (Admin, Encoder, Dispatcher, Driver, Member) does and the daily, monthly, and yearly checklist.',
    sections: 'Sections 1–2, 21',
  },
  {
    title: 'Encoder Desk & Daily Sheets',
    summary: 'How to record Daily Collections, Cash Disbursements, Member Transactions, Fund Transfers, and export the Monthly Report.',
    sections: 'Section 11',
  },
  {
    title: 'Fleet, Cavite Dispatch & Driver QR',
    summary: 'How to schedule dispatches with Cavite or custom locations, print half-A4 Driver QR sheets, and scan trips.',
    sections: 'Sections 7–8',
  },
  {
    title: 'Membership, Officers & Loans',
    summary: 'Approving new members, recording contributions, assigning cooperative officers, and approving or collecting loans.',
    sections: 'Sections 4–5, 10',
  },
  {
    title: 'Operations Inbox & Financial Statements',
    summary: 'Clearing daily alerts, reviewing encoder entries, reading the four Financial Statements, and running Period Close.',
    sections: 'Sections 15–18',
  },
  {
    title: 'Common Questions & Troubleshooting',
    summary: 'Quick answers for everyday situations like unlinked driver profiles, QR printing tips, closed months, and voiding mistakes.',
    sections: 'Section 22',
  },
] as const

export function UserGuidesPage() {
  const { profile } = useAuth()
  const isEncoder = profile?.user_type === 'encoder'

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Guides"
        description={
          isEncoder
            ? 'Step-by-step KAAGAPAY handbook for everyday cooperative and encoder desk tasks.'
            : 'Step-by-step KAAGAPAY handbook explaining every screen, field, and cooperative workflow.'
        }
        icon={<BookOpen className="h-7 w-7" />}
        actions={
          <>
            <Button asChild variant="outline">
              <a href={GUIDE_PDF_URL} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" />
                Open in new tab
              </a>
            </Button>
            <Button asChild>
              <a href={GUIDE_PDF_URL} download={GUIDE_DOWNLOAD_NAME}>
                <Download className="mr-2 h-4 w-4" />
                Download PDF
              </a>
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {QUICK_TOPICS.map((topic) => (
          <Card key={topic.title}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between gap-2 text-sm text-navy">
                <span>{topic.title}</span>
                <span className="text-xs font-normal text-brand-blue">{topic.sections}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-relaxed text-slate-600">{topic.summary}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-brand-blue" />
            <div>
              <CardTitle className="text-base text-navy">KAAGAPAY User Guide (PDF)</CardTitle>
              <p className="text-xs text-slate-500">
                Read the full handbook below, or download a copy for printing and staff training.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <iframe
            title="KAAGAPAY User Guide PDF"
            src={`${GUIDE_PDF_URL}#view=FitH`}
            className="h-[78vh] min-h-[600px] w-full rounded-b-lg border-0 bg-slate-100"
          />
        </CardContent>
      </Card>
    </div>
  )
}
