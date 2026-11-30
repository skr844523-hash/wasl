import { BadgeCheck } from 'lucide-react'
import { useRoles } from '../hooks/roles'

/** Blue tick next to a verified person's name. */
export default function Verified({ id, size = 14 }) {
  const { verified } = useRoles()
  if (!id || !verified.has(id)) return null
  return <BadgeCheck size={size} className="inline-block align-[-2px] mx-0.5 text-sky-400 shrink-0" aria-label="verified" />
}
