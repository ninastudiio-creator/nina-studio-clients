import CrmLayout from './CrmLayout'

// A page that is in the menu but not built yet.
export default function ComingSoon({ title, text }) {
  return (
    <CrmLayout>
      <h1>{title}</h1>
      <div className="card coming-soon">
        <b>בקרוב</b>
        <p>{text}</p>
      </div>
    </CrmLayout>
  )
}
