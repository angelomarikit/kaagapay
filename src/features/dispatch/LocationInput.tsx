import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * Type any place, or pick one of the suggested Cavite locations.
 * A native datalist keeps manual typing fully free while still offering the list.
 */
export function LocationInput({
  label,
  value,
  onChange,
  options,
  placeholder = 'Pick a Cavite area or type a place',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
}) {
  const id = useId()
  const listId = `${id}-list`
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        list={listId}
        className="mt-1"
        value={value}
        maxLength={120}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </div>
  )
}
