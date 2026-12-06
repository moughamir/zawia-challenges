import { useState } from 'react'
import { ClipboardList, LibraryBig, LogOut, Moon, RotateCcw, Shield, Sun, Users } from 'lucide-react'

import { useAuth } from '../lib/auth'
import { cx } from '../lib/cx'
import { isCurrent, Link, useLocation } from '../lib/router'
import { resetDemo } from '../lib/store'
import { useTheme } from '../lib/theme'
import { Button, IconButton } from './Button'
import { Container } from './Container'
import { Modal } from './Modal'
import { useToast } from './Toast'

const TABS = [
  { label: 'Assessments', href: '/assessments', icon: ClipboardList },
  { label: 'Question library', href: '/library', icon: LibraryBig },
  { label: 'Challenge reports', href: '/reports', icon: Users },
]

/** The workspace sub-navigation, the account menu and the reading theme. */
export function WorkspaceBar() {
  const { path } = useLocation()
  const { user, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const [confirm, setConfirm] = useState(false)
  const toast = useToast()

  return (
    <div className="border-b border-white/7 bg-surface/60">
      <Container wide className="flex flex-wrap items-center gap-2 overflow-x-auto py-2">
        <span className="mr-3 hidden shrink-0 items-center gap-2 text-[14px] text-muted md:inline-flex">
          <span aria-hidden className="grid size-6 place-items-center rounded-[7px] bg-brand/15 text-[12px] font-semibold text-brand-text">Z</span>
          {user?.org?.name ?? "ZAW'IA community"}
        </span>
        <nav aria-label="Workspace" className="flex gap-1">
          {TABS.map((t) => {
            const on = isCurrent(t.href, path)
            return (
              <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined} className={cx('inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] px-3 text-[14.5px] transition-colors', on ? 'bg-white/8 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg')}>
                <t.icon aria-hidden className={cx('size-4', on && 'text-brand-text')} />
                {t.label}
              </Link>
            )
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {user?.role === 'owner' && (
            <Link href="/team" className="inline-flex h-10 items-center gap-2 rounded-[10px] px-2.5 text-[13.5px] text-muted hover:bg-white/5 hover:text-fg" aria-label="Team and plan">
              <Shield aria-hidden className="size-4" />
              <span className="hidden lg:inline">Team</span>
            </Link>
          )}
          <IconButton size="sm" label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggle}>
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </IconButton>
          <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => setConfirm(true)} className="hidden sm:inline-flex">
            Reset demo
          </Button>
          {user && (
            <div className="ml-1 flex items-center gap-1 border-l border-white/8 pl-2">
              <span className="hidden max-w-[160px] truncate text-[13px] text-muted xl:inline" title={user.email}>
                {user.name || user.email}
              </span>
              <IconButton size="sm" label="Sign out" onClick={() => void signOut()}>
                <LogOut className="size-4" />
              </IconButton>
            </div>
          )}
        </div>
      </Container>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset demo data?" description="Clears your draft, review notes and demo session in this browser. Saved challenges and submitted reports stay.">
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              resetDemo()
              setConfirm(false)
              toast('Demo data reset.')
            }}
          >
            Reset
          </Button>
        </div>
      </Modal>
    </div>
  )
}
