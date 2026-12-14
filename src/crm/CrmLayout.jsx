import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import './crm.css'

export default function CrmLayout({ children }) {
  const [counts, setCounts] = useState({})

  useEffect(() => {
    Promise.all([
      supabase.from('orders').select('id', { count: 'exact', head: true }).eq('needs_review', true),
      supabase.from('clients').select('id', { count: 'exact', head: true }).eq('needs_review', true),
      supabase.from('orders').select('id', { count: 'exact', head: true }).neq('stage', 'closed'),
    ]).then(([o, c, open]) => setCounts({ review: (o.count || 0) + (c.count || 0), open: open.count || 0 }))
  }, [])

  return (
    <div className="crm">
      <nav className="crm-nav">
        <div className="crm-nav-logo">
          Nina Studio<small>מערכת לקוחות</small>
        </div>
        <NavLink to="/home">השבוע שלי</NavLink>
        <NavLink to="/crm/income">הכנסות</NavLink>
        <NavLink to="/crm/data">נתונים</NavLink>
        <div className="crm-nav-group albums">אלבומים</div>
        <NavLink to="/crm" end>היום באלבומים</NavLink>
        <NavLink to="/crm/orders">
          הזמנות {counts.open > 0 && <span className="count">{counts.open}</span>}
        </NavLink>
        <NavLink to="/crm/clients">לקוחות</NavLink>
        <NavLink to="/crm/leads">לידים</NavLink>
        <NavLink to="/crm/review">
          לבדיקה {counts.review > 0 && <span className="count">{counts.review}</span>}
        </NavLink>
        <div className="crm-nav-group websites">אתרים</div>
        <NavLink to="/websites" end>דשבורד אתרים</NavLink>
        <NavLink to="/websites/all">לקוחות ופרויקטים</NavLink>
        <div className="spacer" />
        <button onClick={() => supabase.auth.signOut()}>התנתקות</button>
      </nav>
      <main className="crm-main">{children}</main>
    </div>
  )
}
