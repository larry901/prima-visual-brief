import { readBriefSearchParams } from '@/lib/portal/links'
import BriefForm from './BriefForm'

export default function BriefPage({
  searchParams,
}: {
  searchParams: {
    name?: string
    email?: string
    shoot?: string
    address?: string
    location?: string
    property?: string
    property_address?: string
  }
}) {
  const prefill = readBriefSearchParams(searchParams)
  return (
    <BriefForm
      key={`${prefill.name}|${prefill.email}|${prefill.shoot}|${prefill.propertyAddress}`}
      initialAgentName={prefill.name}
      initialEmail={prefill.email}
      initialShootDate={prefill.shoot}
      initialPropertyAddress={prefill.propertyAddress}
    />
  )
}
